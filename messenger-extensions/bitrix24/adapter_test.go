package main

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"strings"
	"testing"

	"github.com/EvilFreelancer/coddy-agent/sdk/messenger"
	"github.com/coddy-project/coddy-extentions/messenger-extensions/testutil"
)

func TestBitrixFileUploadUsesJSONBlobWithoutTokenInTemplate(t *testing.T) {
	host := &testutil.Host{Fetch: func(request messenger.FetchRequest) messenger.FetchResponse {
		body := `{"result":{"id":4}}`
		if request.JSONBlob != nil {
			body = `{"result":{"messageId":5}}`
		}
		return messenger.FetchResponse{Status: 200, Base64: base64.StdEncoding.EncodeToString([]byte(body))}
	}}
	client := testutil.Client(host, map[string]string{"base_url": "https://portal/rest/1/${BITRIX_WEBHOOK_TOKEN}", "bot_id": "15"})
	adapter := &bitrixAdapter{}
	peer := messenger.Peer{UserID: "u1", TargetID: "chat5235"}
	if _, err := adapter.Send(context.Background(), client, messenger.SendRequest{Peer: peer, Key: "turn-1", Text: "hello"}); err != nil {
		t.Fatal(err)
	}
	sent := decodeBitrixBody(t, host.LastFetch(t).JSONBody)
	if sent["botId"] != json.Number("15") || sent["dialogId"] != "chat5235" || sent[bitrixBotTokenField] != bitrixBotTokenPlaceholder {
		t.Fatalf("send body %+v", sent)
	}
	if _, err := adapter.SendFile(context.Background(), client, messenger.FileRequest{Peer: peer, Handle: "blob-1", Name: "report.txt", Caption: "report"}); err != nil {
		t.Fatal(err)
	}
	request := host.LastFetch(t)
	if request.JSONBlob == nil || request.JSONBlob.Handle != "blob-1" {
		t.Fatalf("json blob %+v", request.JSONBlob)
	}
	for _, expected := range []string{"${BITRIX_BOT_TOKEN}", "${BLOB_BASE64}", "chat5235"} {
		if !strings.Contains(request.JSONBlob.Template, expected) {
			t.Fatalf("template %q does not contain %q", request.JSONBlob.Template, expected)
		}
	}
	upload := decodeBitrixBody(t, request.JSONBlob.Template)
	if upload["botId"] != json.Number("15") {
		t.Fatalf("upload bot id %#v", upload["botId"])
	}
}

func decodeBitrixBody(t *testing.T, raw string) map[string]any {
	t.Helper()
	decoder := json.NewDecoder(strings.NewReader(raw))
	decoder.UseNumber()
	var body map[string]any
	if err := decoder.Decode(&body); err != nil {
		t.Fatal(err)
	}
	return body
}

func TestBitrixRejectsAppErrors(t *testing.T) {
	host := &testutil.Host{Fetch: func(messenger.FetchRequest) messenger.FetchResponse {
		return messenger.FetchResponse{Status: 200, Base64: base64.StdEncoding.EncodeToString([]byte(`{"error":"ACCESS_DENIED","error_description":"Permission denied"}`))}
	}}
	client := testutil.Client(host, nil)
	a := &bitrixAdapter{}
	if _, err := a.Send(context.Background(), client, messenger.SendRequest{}); err == nil || !strings.Contains(err.Error(), "ACCESS_DENIED") {
		t.Errorf("text send error: %v", err)
	}
	if _, err := a.SendFile(context.Background(), client, messenger.FileRequest{}); err == nil || !strings.Contains(err.Error(), "ACCESS_DENIED") {
		t.Errorf("file send error: %v", err)
	}
}
