package main

import (
	"context"
	"testing"

	"github.com/coddy-project/coddy-extentions/messenger-extensions/testutil"
)

func TestPendingUpdatesDeduplicateAndComplete(t *testing.T) {
	host := &testutil.Host{}
	client := testutil.Client(host, nil)
	update := maxUpdate{UpdateType: "message_created", MessageID: "mid-1"}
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
