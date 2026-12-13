package main

import (
	"context"
	"encoding/json"

	"github.com/EvilFreelancer/coddy-agent/sdk/messenger"
)

const maxPendingUpdatesKey = "max-pending-updates"

func pendingUpdates(ctx context.Context, client *messenger.Client) ([]json.RawMessage, error) {
	var pending []json.RawMessage
	if err := client.KVGet(ctx, maxPendingUpdatesKey, &pending); err != nil {
		return nil, err
	}
	return pending, nil
}

func queueUpdate(ctx context.Context, client *messenger.Client, update maxUpdate) error {
	raw, err := json.Marshal(update)
	if err != nil {
		return err
	}
	pending, err := pendingUpdates(ctx, client)
	if err != nil {
		return err
	}
	for _, existing := range pending {
		if string(existing) == string(raw) {
			return nil
		}
	}
	return client.KVPut(ctx, maxPendingUpdatesKey, append(pending, raw))
}

func completeUpdate(ctx context.Context, client *messenger.Client, update maxUpdate) error {
	raw, err := json.Marshal(update)
	if err != nil {
		return err
	}
	pending, err := pendingUpdates(ctx, client)
	if err != nil {
		return err
	}
	kept := pending[:0]
	for _, existing := range pending {
		if string(existing) != string(raw) {
			kept = append(kept, existing)
		}
	}
	return client.KVPut(ctx, maxPendingUpdatesKey, kept)
}

func (a *maxAdapter) replayUpdates(ctx context.Context, client *messenger.Client) error {
	pending, err := pendingUpdates(ctx, client)
	if err != nil {
		return err
	}
	for _, raw := range pending {
		var update maxUpdate
		if err := json.Unmarshal(raw, &update); err != nil {
			return err
		}
		if err := a.handleUpdate(ctx, client, update); err != nil {
			return err
		}
		if err := completeUpdate(ctx, client, update); err != nil {
			return err
		}
	}
	return nil
}
