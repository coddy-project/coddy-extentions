package main

import (
	"context"
	"fmt"
	"net/url"
	"strconv"

	"github.com/EvilFreelancer/coddy-agent/sdk/messenger"
	"github.com/coddy-project/coddy-extentions/messenger-extensions/internal/wire"
)

const commandPageSize = 10

func (a *maxAdapter) command(ctx context.Context, client *messenger.Client, peer messenger.Peer, key, name, arguments string) error {
	result, err := client.Command(ctx, messenger.CommandRequest{Peer: peer, Message: messenger.CommandMessage{Key: key, Name: name, Arguments: arguments}})
	if err != nil {
		return err
	}
	if result.Kind == "options" {
		_, err = a.sendMessage(ctx, client, peer, "", commandMenu(result, 0, arguments != ""))
		return err
	}
	if name == "resume" && result.SessionID != "" {
		if peer.IsGroup {
			// A group must explicitly ask to publish transcript text.
			body := historyMenu(result.Text, historyButton(result.SessionID, 0, "Показать историю в группе"))
			_, err = a.sendMessage(ctx, client, peer, "", body)
			return err
		}
		// The switch already succeeded. If the preview fails, still confirm
		// the new binding without retrying the switch.
		preview, err := client.Command(ctx, messenger.CommandRequest{Peer: peer, Message: messenger.CommandMessage{Key: key, Name: "history", Arguments: result.SessionID}})
		if err == nil && preview.History != nil {
			_, err = a.sendMessage(ctx, client, peer, "", historyCard(client, preview, result.Text))
			return err
		}
	}
	if result.History != nil {
		_, err = a.sendMessage(ctx, client, peer, "", historyCard(client, result, ""))
		return err
	}
	if result.Text == "" {
		return nil
	}
	_, err = a.Send(ctx, client, messenger.SendRequest{Peer: peer, Key: key, Text: result.Text, Format: result.Format})
	return err
}

// Refresh the menu from the host on every click, including after a policy
// reload. Never replay a search here: a single remaining match would bind it.
func (a *maxAdapter) changePage(ctx context.Context, client *messenger.Client, peer messenger.Peer, mid, key, name, value string) error {
	page, err := strconv.Atoi(value)
	if err != nil || page < 0 || (name != "model" && name != "resume") {
		return errMalformedUpdate
	}
	result, err := client.Command(ctx, messenger.CommandRequest{Peer: peer, Message: messenger.CommandMessage{Key: key, Name: name}})
	if err != nil {
		return err
	}
	if result.Kind != "options" || result.Name != name || len(result.Options) == 0 {
		return nil
	}
	page = min(page, (len(result.Options)-1)/commandPageSize)
	body := commandMenu(result, page, false)
	return a.editMenu(ctx, client, mid, body)
}

func (a *maxAdapter) editMenu(ctx context.Context, client *messenger.Client, mid string, body map[string]any) error {
	return wire.JSON(ctx, client, "PUT", a.base+"/messages?message_id="+url.QueryEscape(mid)+"&disable_link_preview=true", maxAuth(), body, nil)
}

func commandMenu(result messenger.CommandResult, page int, filtered bool) map[string]any {
	start := page * commandPageSize
	end := min(start+commandPageSize, len(result.Options))
	var rows [][]map[string]string
	button := func(label, payload string) map[string]string {
		return map[string]string{"type": "callback", "text": clipMAXText(label, 128), "payload": payload}
	}
	for _, option := range result.Options[start:end] {
		rows = append(rows, []map[string]string{button(option.Label, "command:"+result.Name+":"+option.ID)})
	}
	text := result.Text
	if filtered && end < len(result.Options) {
		text += fmt.Sprintf("\nПоказаны первые %d из %d. Уточните запрос /resume.", end, len(result.Options))
	} else if len(result.Options) > commandPageSize {
		text += fmt.Sprintf(" (%d/%d)", page+1, (len(result.Options)-1)/commandPageSize+1)
		var nav []map[string]string
		prefix := "page:" + result.Name + ":"
		if page > 0 {
			nav = append(nav, button("← Назад", prefix+strconv.Itoa(page-1)))
		}
		if end < len(result.Options) {
			nav = append(nav, button("Дальше →", prefix+strconv.Itoa(page+1)))
		}
		rows = append(rows, nav)
	}
	return map[string]any{"text": text, "attachments": []any{map[string]any{"type": "inline_keyboard", "payload": map[string]any{"buttons": rows}}}}
}
