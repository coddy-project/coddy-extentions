package main

import (
	"context"
	"fmt"
	"strconv"
	"strings"

	"github.com/EvilFreelancer/coddy-agent/sdk/messenger"
)

func historyButton(id string, page int, label string) map[string]string {
	return map[string]string{"type": "callback", "text": label, "payload": "history:" + id + ":" + strconv.Itoa(page)}
}

func historyMenu(text string, buttons ...map[string]string) map[string]any {
	body := map[string]any{"text": text, "attachments": []any{}}
	if len(buttons) > 0 {
		body["attachments"] = []any{map[string]any{"type": "inline_keyboard", "payload": map[string]any{"buttons": [][]map[string]string{buttons}}}}
	}
	return body
}

func historyCard(client *messenger.Client, result messenger.CommandResult, confirmation string) map[string]any {
	h := result.History
	head := h.Title
	if confirmation != "" {
		head = confirmation
	}
	head = fmt.Sprintf("%s\nСообщений: %d", clipMAXText(head, 300), h.Total)
	var buttons []map[string]string
	body := result.Text
	if h.Pages > 0 {
		head += fmt.Sprintf(" · Страница %d из %d", h.Page+1, h.Pages)
		body = h.Text
		if h.Page > 0 {
			buttons = append(buttons, historyButton(result.SessionID, h.Page-1, "← Новее"))
		}
		if h.HasMore {
			buttons = append(buttons, historyButton(result.SessionID, h.Page+1, "Старее →"))
		}
	} else if h.Total > 0 {
		if len(h.Lines) > 0 {
			var preview []string
			for _, line := range h.Lines {
				author := client.Setting("history_user_text")
				if line.Role == "assistant" {
					author = client.Setting("history_assistant_text")
				}
				if author == "" {
					author = line.Role
				}
				preview = append(preview, clipMAXText(author, 26)+": "+clipMAXText(strings.Join(strings.Fields(line.Text), " "), 200))
			}
			body = strings.Join(preview, "\n")
		}
		buttons = append(buttons, historyButton(result.SessionID, 0, "Вся история"))
	}
	return historyMenu(head+"\n\n"+body, buttons...)
}

func (a *maxAdapter) historyPage(ctx context.Context, client *messenger.Client, peer messenger.Peer, mid, key, id, value string) error {
	page, err := strconv.Atoi(value)
	if err != nil || page < 0 {
		return errMalformedUpdate
	}
	result, err := client.Command(ctx, messenger.CommandRequest{Peer: peer, Message: messenger.CommandMessage{Key: key, Name: "history", Arguments: id + " " + strconv.Itoa(page)}})
	if err != nil {
		return err
	}
	if result.History == nil || result.SessionID != id {
		// Never overwrite a shared card with a denial for a different reader.
		return nil
	}
	return a.editMenu(ctx, client, mid, historyCard(client, result, ""))
}
