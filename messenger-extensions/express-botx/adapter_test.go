package main

import (
	"context"
	"encoding/base64"
	"testing"

	"github.com/EvilFreelancer/coddy-agent/sdk/messenger"
	"github.com/coddy-project/coddy-extentions/messenger-extensions/testutil"
)

func TestExpressBotxServiceUsesMultiSendResult(t *testing.T) {
	host := &testutil.Host{Fetch: func(request messenger.FetchRequest) messenger.FetchResponse {
		return messenger.FetchResponse{Status: 200, Base64: "eyJyZXN1bHRzIjpbeyJzeW5jX2lkIjoic3luYy0xIn1dLCJlcnJvcnMiOltdfQ=="}
	}}
	client := testutil.Client(host, map[string]string{"service_url": "http://127.0.0.1:8080"})
	adapter := &expressBotxAdapter{}
	response, err := adapter.Send(context.Background(), client, messenger.SendRequest{Peer: messenger.Peer{UserID: "u1", TargetID: "chat-1"}, Text: "hello"})
	if err != nil || response.MessageKey != "sync-1" {
		t.Fatalf("response %+v, err %v", response, err)
	}
	request := host.LastFetch(t)
	if request.URL != "http://127.0.0.1:8080/api/v1/send" || request.Headers["Authorization"] != "Bearer ${EXPRESS_BOTX_API_KEY}" {
		t.Fatalf("request %+v", request)
	}
}

func TestExpressBotxRejectsSendErrorsWithResults(t *testing.T) {
	host := &testutil.Host{Fetch: func(messenger.FetchRequest) messenger.FetchResponse {
		return messenger.FetchResponse{Status: 200, Base64: base64.StdEncoding.EncodeToString([]byte(`{"results":[{"sync_id":"s"}],"errors":["rejected"]}`))}
	}}
	client := testutil.Client(host, nil)
	a := &expressBotxAdapter{}
	if _, err := a.Send(context.Background(), client, messenger.SendRequest{}); err == nil {
		t.Error("text send accepted app error")
	}
	if _, err := a.SendFile(context.Background(), client, messenger.FileRequest{}); err == nil {
		t.Error("file send accepted app error")
	}
}
