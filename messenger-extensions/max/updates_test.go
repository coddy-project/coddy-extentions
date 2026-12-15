package main

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"github.com/EvilFreelancer/coddy-agent/sdk/messenger"
	"github.com/coddy-project/coddy-extentions/messenger-extensions/testutil"
)

func TestPendingUpdatesDeduplicateAndComplete(t *testing.T) {
	host := &testutil.Host{}
	client := testutil.Client(host, nil)
	update := json.RawMessage(`{"update_type":"message_created","message_id":"mid-1"}`)
	if err := queueUpdate(context.Background(), client, update); err != nil {
		t.Fatal(err)
	}
	if err := queueUpdate(context.Background(), client, update); err != nil {
		t.Fatal(err)
	}
	pending, err := pendingUpdates(context.Background(), client)
	if err != nil || len(pending) != 1 {
		t.Fatalf("pending %d, err %v", len(pending), err)
	}
	if err := completeUpdate(context.Background(), client, update); err != nil {
		t.Fatal(err)
	}
	pending, err = pendingUpdates(context.Background(), client)
	if err != nil || len(pending) != 0 {
		t.Fatalf("pending after completion %d, err %v", len(pending), err)
	}
}

func TestMAXReplayDiscardsMalformedAndForbiddenUpdates(t *testing.T) {
	ctx := context.Background()
	host := &maxFailingHost{fail: func(request messenger.HostRequest) error {
		if request.Operation == "channel.deliver" && strings.Contains(string(request.Data), `"key":"forbidden"`) {
			return &messenger.Failure{Code: "permission_denied"}
		}
		return nil
	}}
	client := messenger.NewClient(host, messenger.Channel{Name: "demo/main"})
	pending := []json.RawMessage{
		json.RawMessage(`"malformed record"`),
		json.RawMessage(`{"update_type":"message_created","message":[]}`),
		json.RawMessage(`{"update_type":"message_created","message":{"sender":{"user_id":42},"body":{"mid":"forbidden","text":"hi"}}}`),
		json.RawMessage(`{"update_type":"message_created","message":{"sender":{"user_id":42},"body":{"mid":"valid","text":"hi"}}}`),
	}
	if err := client.KVPut(ctx, maxPendingUpdatesKey, pending); err != nil {
		t.Fatal(err)
	}
	if err := (&maxAdapter{}).replayUpdates(ctx, client); err != nil {
		t.Fatal(err)
	}
	remaining, err := pendingUpdates(ctx, client)
	if err != nil || len(remaining) != 0 {
		t.Fatalf("pending %s, err %v", remaining, err)
	}
	for _, call := range host.Calls {
		if call.Operation == "channel.deliver" && strings.Contains(string(call.Data), `"key":"valid"`) {
			return
		}
	}
	t.Fatal("valid update was not delivered")
}

func TestMAXReplayKeepsRetryableUpdate(t *testing.T) {
	ctx := context.Background()
	failure := &messenger.Failure{Code: "queue_full"}
	host := &maxFailingHost{fail: func(request messenger.HostRequest) error {
		if request.Operation == "channel.deliver" {
			return failure
		}
		return nil
	}}
	client := messenger.NewClient(host, messenger.Channel{Name: "demo/main"})
	raw := json.RawMessage(`{"update_type":"message_created","message":{"sender":{"user_id":42},"body":{"mid":"retry","text":"hi"}}}`)
	if err := queueUpdate(ctx, client, raw); err != nil {
		t.Fatal(err)
	}
	if err := (&maxAdapter{}).replayUpdates(ctx, client); !errors.Is(err, failure) {
		t.Fatalf("replay failure %v", err)
	}
	remaining, err := pendingUpdates(ctx, client)
	if err != nil || len(remaining) != 1 || string(remaining[0]) != string(raw) {
		t.Fatalf("pending %s, err %v", remaining, err)
	}
}

func TestMAXPollAdvancesMarkerPastMalformedUpdate(t *testing.T) {
	ctx := context.Background()
	stop := errors.New("test stopped polling")
	host := &maxFailingHost{fail: func(request messenger.HostRequest) error {
		if request.Operation == "time.sleep" {
			return stop
		}
		return nil
	}}
	host.Fetch = func(messenger.FetchRequest) messenger.FetchResponse {
		page := `{"marker":17,"updates":[false, { "update_type":"message_created","message":{"sender":{"user_id":42},"body":{"mid":"valid","text":"hi"}} }]}`
		return messenger.FetchResponse{Status: 200, Base64: base64.StdEncoding.EncodeToString([]byte(page))}
	}
	client := messenger.NewClient(host, messenger.Channel{Name: "demo/main"})
	if err := (&maxAdapter{}).Serve(ctx, client); !errors.Is(err, stop) {
		t.Fatalf("serve error %v", err)
	}
	if marker := string(host.KV["max-marker"]); marker != "17" {
		t.Fatalf("stored marker %q, want 17", marker)
	}
	if pending, err := pendingUpdates(ctx, client); err != nil || len(pending) != 0 {
		t.Fatalf("pending %s, err %v", pending, err)
	}
}
