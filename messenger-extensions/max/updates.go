package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"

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

func queueUpdate(ctx context.Context, client *messenger.Client, raw json.RawMessage) error {
	pending, err := pendingUpdates(ctx, client)
	if err != nil {
		return err
	}
	for _, existing := range pending {
		if bytes.Equal(existing, raw) {
			return nil
		}
	}
	return client.KVPut(ctx, maxPendingUpdatesKey, append(pending, raw))
}

func completeUpdate(ctx context.Context, client *messenger.Client, raw json.RawMessage) error {
	pending, err := pendingUpdates(ctx, client)
	if err != nil {
		return err
	}
	kept := pending[:0]
	for _, existing := range pending {
		if !bytes.Equal(existing, raw) {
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
		if err := a.processUpdate(ctx, client, raw); err != nil {
			return err
		}
	}
	return nil
}

func (a *maxAdapter) processUpdate(ctx context.Context, client *messenger.Client, raw json.RawMessage) error {
	var update maxUpdate
	if json.Unmarshal(raw, &update) == nil {
		if err := a.handleUpdate(ctx, client, update); err != nil && !permanentUpdateError(err) {
			return err
		}
	}
	return completeUpdate(ctx, client, raw)
}

var errMalformedUpdate = errors.New("malformed MAX update")

func permanentUpdateError(err error) bool {
	if errors.Is(err, errMalformedUpdate) {
		return true
	}
	var failure *messenger.Failure
	if !errors.As(err, &failure) || failure.Transient {
		return false
	}
	switch failure.Code {
	case "invalid_request", "permission_denied", "http_400", "http_403", "http_404", "http_410":
		return true
	default:
		return false
	}
}
