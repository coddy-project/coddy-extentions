package main

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/EvilFreelancer/coddy-agent/sdk/messenger"
	"github.com/coddy-project/coddy-extentions/messenger-extensions/testutil"
)

func TestVKTeamsSendAndFileUseTokenAndIdempotencyKey(t *testing.T) {
	host := &testutil.Host{Fetch: func(messenger.FetchRequest) messenger.FetchResponse {
		return messenger.FetchResponse{Status: 200, Base64: "eyJvayI6dHJ1ZSwibXNnSWQiOiIxIn0="}
	}}
	client := testutil.Client(host, nil)
	adapter := &vkTeamsAdapter{}
	peer := messenger.Peer{UserID: "u1", TargetID: "chat-1"}
	if _, err := adapter.Send(context.Background(), client, messenger.SendRequest{Peer: peer, Key: "turn-1", Text: "hello"}); err != nil {
		t.Fatal(err)
	}
	request := host.LastFetch(t)
	for _, expected := range []string{"chatId=chat-1", "request-id=turn-1", "token=${VK_TEAMS_TOKEN}"} {
		if !strings.Contains(request.URL, expected) {
			t.Fatalf("URL %q does not contain %q", request.URL, expected)
		}
	}
	if _, err := adapter.SendFile(context.Background(), client, messenger.FileRequest{Peer: peer, Handle: "blob-1", Name: "a.txt"}); err != nil {
		t.Fatal(err)
	}
	request = host.LastFetch(t)
	if len(request.Multipart) != 1 || request.Multipart[0].Name != "file" || request.Multipart[0].Handle != "blob-1" {
		t.Fatalf("multipart %+v", request.Multipart)
	}
}

func TestVKFailuresAndMediaHosts(t *testing.T) {
	ctx := context.Background()
	host := &testutil.Host{Fetch: func(messenger.FetchRequest) messenger.FetchResponse {
		return messenger.FetchResponse{Status: 200, Base64: "eyJvayI6ZmFsc2V9"}
	}}
	c := testutil.Client(host, nil)
	a := &vkTeamsAdapter{}
	if _, err := a.Send(ctx, c, messenger.SendRequest{}); err == nil {
		t.Error("send accepted failure")
	}
	if _, err := a.SendFile(ctx, c, messenger.FileRequest{}); err == nil {
		t.Error("file accepted failure")
	}
	for _, address := range []string{"http://api.myteam.mail.ru/x", "https://evil.example/x", "https://api.myteam.mail.ru.evil.example/x", "https://api.myteam.mail.ru/${VK_TEAMS_TOKEN}"} {
		if _, err := a.download(ctx, c, vkFilePayload{URL: address}, "file"); err == nil {
			t.Errorf("accepted %s", address)
		}
	}
	host.Fetch = func(messenger.FetchRequest) messenger.FetchResponse { return messenger.FetchResponse{Status: 500} }
	var msg vkMessagePayload
	msg.Parts = append(msg.Parts, struct {
		Type    string        `json:"type"`
		Payload vkFilePayload `json:"payload"`
	}{Type: "file"})
	if err := a.deliver(ctx, c, msg); err == nil {
		t.Error("download failure discarded")
	}
}

func TestVKTrustedMediaHost(t *testing.T) {
	h := &testutil.Host{Fetch: func(messenger.FetchRequest) messenger.FetchResponse {
		return messenger.FetchResponse{Status: 200, Handle: "blob"}
	}}
	c := testutil.Client(h, map[string]string{"trusted_media_hosts": "cdn.example, other.example"})
	for _, host := range []string{"api.myteam.mail.ru", "cdn.example"} {
		if _, err := (&vkTeamsAdapter{}).download(context.Background(), c, vkFilePayload{URL: "https://" + host + "/x"}, "file"); err != nil {
			t.Fatal(err)
		}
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
	if err := (&vkTeamsAdapter{}).Serve(context.Background(), c); err == nil || h.sleeps != 1 {
		t.Fatalf("err=%v sleeps=%d", err, h.sleeps)
	}
}

func TestSendRejectsMissingID(t *testing.T) {
	h := &testutil.Host{Fetch: func(messenger.FetchRequest) messenger.FetchResponse {
		return messenger.FetchResponse{Status: 200, Base64: "eyJvayI6dHJ1ZX0="}
	}}
	c := testutil.Client(h, nil)
	a := &vkTeamsAdapter{}
	if _, err := a.Send(context.Background(), c, messenger.SendRequest{}); err == nil {
		t.Error("text without ID accepted")
	}
	if _, err := a.SendFile(context.Background(), c, messenger.FileRequest{}); err == nil {
		t.Error("file without ID accepted")
	}
}

func TestMissingMediaDoesNotBlockPolling(t *testing.T) {
	host := &testutil.Host{Fetch: func(messenger.FetchRequest) messenger.FetchResponse { return messenger.FetchResponse{Status: 404} }}
	var update vkMessagePayload
	if err := json.Unmarshal([]byte(`{"parts":[{"type":"file","payload":{"fileId":"gone"}}]}`), &update); err != nil {
		t.Fatal(err)
	}
	if err := (&vkTeamsAdapter{}).deliver(t.Context(), testutil.Client(host, nil), update); err != nil {
		t.Fatal(err)
	}
	last := host.Calls[len(host.Calls)-1]
	if last.Operation != "channel.deliver" || !strings.Contains(string(last.Data), "Attachment unavailable") {
		t.Fatal("missing delivery warning")
	}
}
