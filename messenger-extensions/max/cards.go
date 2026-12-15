package main

import (
	"context"
	"net/url"
	"strings"

	"github.com/EvilFreelancer/coddy-agent/sdk/messenger"
	"github.com/coddy-project/coddy-extentions/messenger-extensions/internal/wire"
)

const maxPendingCardsKey = "max-card-pending"

func maxCardNoteKey(askID string) string   { return "max-card-note:" + askID }
func maxCardLabelsKey(askID string) string { return "max-card-labels:" + askID }

func (a *maxAdapter) answeredNote(ctx context.Context, client *messenger.Client, askID, choice string) string {
	var labels map[string]string
	if err := client.KVGet(ctx, maxCardLabelsKey(askID), &labels); err == nil {
		if label := strings.TrimSpace(labels[choice]); label != "" {
			return "Ответ: " + label
		}
	}
	return "Ответ получен."
}

func (a *maxAdapter) settleCardOnce(ctx context.Context, client *messenger.Client, askID string) error {
	var mid string
	if err := client.KVGet(ctx, maxCardKey(askID), &mid); err != nil {
		return err
	}
	if mid == "" {
		return finishCard(ctx, client, askID)
	}
	var note string
	if err := client.KVGet(ctx, maxCardNoteKey(askID), &note); err != nil {
		return err
	}
	query := url.Values{"message_id": {mid}, "disable_link_preview": {"true"}}
	if err := wire.JSON(ctx, client, "PUT", a.base+"/messages?"+query.Encode(), maxAuth(), map[string]any{
		"text": note, "attachments": []any{},
	}, nil); err != nil && !permanentUpdateError(err) {
		// The edit is queued independently of the already accepted answer.
		return nil
	}
	return finishCard(ctx, client, askID)
}

func finishCard(ctx context.Context, client *messenger.Client, askID string) error {
	for _, key := range []string{maxCardKey(askID), maxCardNoteKey(askID), maxCardLabelsKey(askID)} {
		if err := client.KVPut(ctx, key, ""); err != nil {
			return err
		}
	}
	return removePendingCard(ctx, client, askID)
}

func (a *maxAdapter) retryCards(ctx context.Context, client *messenger.Client) error {
	var pending []string
	if err := client.KVGet(ctx, maxPendingCardsKey, &pending); err != nil {
		return err
	}
	for _, askID := range pending {
		if err := a.settleCardOnce(ctx, client, askID); err != nil {
			return err
		}
	}
	return nil
}

func addPendingCard(ctx context.Context, client *messenger.Client, askID string) error {
	var pending []string
	if err := client.KVGet(ctx, maxPendingCardsKey, &pending); err != nil {
		return err
	}
	for _, existing := range pending {
		if existing == askID {
			return nil
		}
	}
	return client.KVPut(ctx, maxPendingCardsKey, append(pending, askID))
}

func removePendingCard(ctx context.Context, client *messenger.Client, askID string) error {
	var pending []string
	if err := client.KVGet(ctx, maxPendingCardsKey, &pending); err != nil {
		return err
	}
	kept := pending[:0]
	for _, existing := range pending {
		if existing != askID {
			kept = append(kept, existing)
		}
	}
	return client.KVPut(ctx, maxPendingCardsKey, kept)
}
