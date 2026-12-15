package main

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/EvilFreelancer/coddy-agent/sdk/messenger"
	"github.com/coddy-project/coddy-extentions/messenger-extensions/testutil"
)

func TestYandexSendUsesPayloadIDAndMultipartFile(t *testing.T) {
	host := &testutil.Host{Fetch: func(messenger.FetchRequest) messenger.FetchResponse {
		return messenger.FetchResponse{Status: 200, Base64: "eyJvayI6dHJ1ZSwibWVzc2FnZV9pZCI6NDJ9"}
	}}
	client := testutil.Client(host, map[string]string{})
	adapter := &yandexAdapter{}
	peer := messenger.Peer{UserID: "u1", TargetID: "chat-1"}
	if _, err := adapter.Send(context.Background(), client, messenger.SendRequest{Peer: peer, Key: "turn-1", Text: "hello"}); err != nil {
		t.Fatal(err)
	}
	request := host.LastFetch(t)
	var body map[string]any
	if err := json.Unmarshal([]byte(request.JSONBody), &body); err != nil {
		t.Fatal(err)
	}
	if body["payload_id"] != "turn-1" || body["chat_id"] != "chat-1" || request.Headers["Authorization"] != "OAuth ${YANDEX_OAUTH_TOKEN}" {
		t.Fatalf("body %+v, headers %+v", body, request.Headers)
	}
	if _, err := adapter.SendFile(context.Background(), client, messenger.FileRequest{Peer: peer, Key: "file-1", Handle: "blob-1", Name: "a.txt", Size: 1}); err != nil {
		t.Fatal(err)
	}
	request = host.LastFetch(t)
	if len(request.Multipart) != 2 || request.Multipart[0].Name != "document" || request.Multipart[0].Handle != "blob-1" || request.Multipart[1].Value != "chat-1" {
		t.Fatalf("multipart %+v", request.Multipart)
	}
}

func TestYandexSendParsesMessageID(t *testing.T) {
	host := &testutil.Host{Fetch: func(request messenger.FetchRequest) messenger.FetchResponse {
		return messenger.FetchResponse{Status: 200, Base64: "eyJtZXNzYWdlX2lkIjo0Mn0="}
	}}
	client := testutil.Client(host, nil)
	adapter := &yandexAdapter{}
	response, err := adapter.Send(context.Background(), client, messenger.SendRequest{Peer: messenger.Peer{UserID: "u1"}, Text: "hello"})
	if err != nil || response.MessageKey != "42" {
		t.Fatalf("response %+v, err %v", response, err)
	}
	if !strings.Contains(host.LastFetch(t).URL, "sendText") {
		t.Fatal("wrong endpoint")
	}
}

func TestYandexFailuresAndTyping(t *testing.T) {
	ctx := context.Background()
	host := &testutil.Host{Fetch: func(messenger.FetchRequest) messenger.FetchResponse {
		return messenger.FetchResponse{Status: 200, Base64: "eyJvayI6ZmFsc2V9"}
	}}
	c := testutil.Client(host, nil)
	a := &yandexAdapter{}
	if _, err := a.Send(ctx, c, messenger.SendRequest{}); err == nil {
		t.Error("send accepted failure")
	}
	if _, err := a.SendFile(ctx, c, messenger.FileRequest{}); err == nil {
		t.Error("file accepted failure")
	}
	if err := a.Typing(ctx, c, "user:alice", true); err != nil {
		t.Fatal(err)
	}
	var body map[string]string
	if err := json.Unmarshal([]byte(host.LastFetch(t).JSONBody), &body); err != nil {
		t.Fatal(err)
	}
	if body["user_id"] != "alice" {
		t.Fatalf("typing target %v", body)
	}
	host.Fetch = func(messenger.FetchRequest) messenger.FetchResponse { return messenger.FetchResponse{Status: 500} }
	if err := a.deliver(ctx, c, yandexUpdate{File: &yandexFile{ID: "x"}}); err == nil {
		t.Error("download failure discarded")
	}
}

type pollHost struct {
	testutil.Host
	sleeps int
}

func (h *pollHost) Call(ctx context.Context, req messenger.HostRequest) (json.RawMessage, error) {
	if req.Operation == "time.sleep" {
		h.sleeps++
		return json.RawMessage(`{"cancelled":true}`), nil
	}
	return h.Host.Call(ctx, req)
}
func TestPollFailureBacksOff(t *testing.T) {
	h := &pollHost{Host: testutil.Host{Fetch: func(messenger.FetchRequest) messenger.FetchResponse {
		return messenger.FetchResponse{Status: 200, Base64: "eyJvayI6ZmFsc2V9"}
	}}}
	c := messenger.NewClient(h, messenger.Channel{})
	if err := (&yandexAdapter{}).Serve(context.Background(), c); err == nil || h.sleeps != 1 {
		t.Fatalf("err=%v sleeps=%d", err, h.sleeps)
	}
}

func TestSendRejectsMissingID(t *testing.T) {
	h := &testutil.Host{Fetch: func(messenger.FetchRequest) messenger.FetchResponse {
		return messenger.FetchResponse{Status: 200, Base64: "eyJvayI6dHJ1ZX0="}
	}}
	c := testutil.Client(h, nil)
	a := &yandexAdapter{}
	if _, err := a.Send(context.Background(), c, messenger.SendRequest{}); err == nil {
		t.Error("text without ID accepted")
	}
	if _, err := a.SendFile(context.Background(), c, messenger.FileRequest{}); err == nil {
		t.Error("file without ID accepted")
	}
}

func TestYandexUserTextDoesNotExpandSecrets(t *testing.T) {
	h := &testutil.Host{Fetch: func(messenger.FetchRequest) messenger.FetchResponse {
		return messenger.FetchResponse{Status: 200, Base64: "eyJtZXNzYWdlX2lkIjo0Mn0="}
	}}
	c := testutil.Client(h, nil)
	if _, err := (&yandexAdapter{}).Send(context.Background(), c, messenger.SendRequest{Text: "${YANDEX_OAUTH_TOKEN}"}); err != nil {
		t.Fatal(err)
	}
	body := h.LastFetch(t).JSONBody
	if strings.Contains(body, "${YANDEX_OAUTH_TOKEN}") {
		t.Fatalf("unescaped template in %s", body)
	}
	var parsed map[string]any
	if err := json.Unmarshal([]byte(body), &parsed); err != nil || parsed["text"] != "${YANDEX_OAUTH_TOKEN}" {
		t.Fatalf("body %s err %v", body, err)
	}
}

func TestMissingMediaDoesNotBlockPolling(t *testing.T) {
	host := &testutil.Host{Fetch: func(messenger.FetchRequest) messenger.FetchResponse { return messenger.FetchResponse{Status: 404} }}
	var update yandexUpdate
	if err := json.Unmarshal([]byte(`{"file":{"id":"gone"}}`), &update); err != nil {
		t.Fatal(err)
	}
	if err := (&yandexAdapter{}).deliver(t.Context(), testutil.Client(host, nil), update); err != nil {
		t.Fatal(err)
	}
	last := host.Calls[len(host.Calls)-1]
	if last.Operation != "channel.deliver" || !strings.Contains(string(last.Data), "Attachment unavailable") {
		t.Fatal("missing delivery warning")
	}
}
