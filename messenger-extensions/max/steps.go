package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/url"
	"strconv"
	"strings"
	"unicode/utf16"

	"github.com/EvilFreelancer/coddy-agent/sdk/messenger"
)

const (
	maxStepsPerTurn    = 12
	maxStepCardText    = 3500
	maxStepPreviewText = 500
	maxStepPageText    = 2000
)

func (a *maxAdapter) Step(ctx context.Context, client *messenger.Client, request messenger.StepRequest) (messenger.StepResponse, error) {
	a.init(client)
	if err := client.KVPut(ctx, "max-step:"+request.Step.ToolCallID, request.Step); err != nil {
		return messenger.StepResponse{}, err
	}
	if request.Step.Seq == 1 {
		count := 0
		if err := client.KVGet(ctx, "max-step-count:"+request.TurnID, &count); err != nil {
			return messenger.StepResponse{}, err
		}
		count++
		if err := client.KVPut(ctx, "max-step-count:"+request.TurnID, count); err != nil {
			return messenger.StepResponse{}, err
		}
		if count > maxStepsPerTurn {
			return a.stepOverflow(ctx, client, request, count-maxStepsPerTurn)
		}
	}
	body := map[string]any{
		"text": maxStepText(request.Step),
		"attachments": []any{map[string]any{"type": "inline_keyboard", "payload": map[string]any{
			"buttons": []any{[]map[string]string{{"type": "callback", "text": "Подробности", "payload": "step:" + request.Step.ToolCallID + ":0"}}},
		}}},
	}
	if request.MessageKey == "" {
		response, err := a.sendMessage(ctx, client, request.Peer, request.Conversation, body)
		return messenger.StepResponse{MessageKey: response.MessageKey}, err
	}
	query := url.Values{"message_id": {request.MessageKey}, "disable_link_preview": {"true"}}
	if err := client.JSON(ctx, "PUT", a.base+"/messages?"+query.Encode(), maxAuth(), body, nil); err != nil {
		return messenger.StepResponse{}, err
	}
	return messenger.StepResponse{MessageKey: request.MessageKey}, nil
}

func (a *maxAdapter) stepOverflow(ctx context.Context, client *messenger.Client, request messenger.StepRequest, hidden int) (messenger.StepResponse, error) {
	messageKey := request.MessageKey
	if messageKey == "" {
		if err := client.KVGet(ctx, "max-step-overflow:"+request.TurnID, &messageKey); err != nil {
			return messenger.StepResponse{}, err
		}
	}
	body := map[string]any{"text": fmt.Sprintf("⚙️ Ещё %d шагов не показываю: за один ход их было слишком много", hidden)}
	if messageKey != "" {
		query := url.Values{"message_id": {messageKey}, "disable_link_preview": {"true"}}
		if err := client.JSON(ctx, "PUT", a.base+"/messages?"+query.Encode(), maxAuth(), body, nil); err != nil {
			return messenger.StepResponse{}, err
		}
		return messenger.StepResponse{MessageKey: messageKey}, nil
	}
	response, err := a.sendMessage(ctx, client, request.Peer, request.Conversation, body)
	if err == nil && response.MessageKey != "" {
		err = client.KVPut(ctx, "max-step-overflow:"+request.TurnID, response.MessageKey)
	}
	return messenger.StepResponse{MessageKey: response.MessageKey}, err
}

func maxStepText(step messenger.Step) string {
	title := strings.TrimSpace(step.Title)
	if title == "" {
		title = step.Name
	}
	if title == "" {
		title = step.ToolCallID
	}
	text := "⚙️ " + title
	if step.Text != "" && step.Text != title {
		text += "\n\n" + clipMAXText(step.Text, maxStepPreviewText)
	}
	switch step.Status {
	case "completed":
		text += "\n\n✅ Готово"
	case "failed":
		text += "\n\n⛔ Ошибка"
	case "cancelled":
		text += "\n\n⏹ Остановлено"
	}
	return clipMAXText(text, maxStepCardText)
}

func clipMAXText(text string, budget int) string {
	if len(utf16.Encode([]rune(quietMAXLinks(text)))) <= budget {
		return text
	}
	runes := []rune(text)
	for end := len(runes); end > 1; end-- {
		candidate := string(runes[:end]) + "…"
		if len(utf16.Encode([]rune(quietMAXLinks(candidate)))) <= budget {
			return candidate
		}
	}
	return "…"
}

func (a *maxAdapter) showStepDetails(ctx context.Context, client *messenger.Client, update maxUpdate, callbackID, toolCallID, pageToken string) error {
	var step messenger.Step
	if err := client.KVGet(ctx, "max-step:"+toolCallID, &step); err != nil {
		return err
	}
	mid := update.MessageID
	if mid == "" {
		var message maxMessage
		if err := json.Unmarshal(update.Message, &message); err == nil {
			mid = message.Body.Mid
		}
	}
	if mid == "" {
		return fmt.Errorf("step details have no message id")
	}
	if pageToken == "card" {
		body := map[string]any{
			"text": maxStepText(step),
			"attachments": []any{map[string]any{"type": "inline_keyboard", "payload": map[string]any{
				"buttons": []any{[]map[string]string{{"type": "callback", "text": "Подробности", "payload": "step:" + toolCallID + ":0"}}},
			}}},
		}
		return client.JSON(ctx, "PUT", a.base+"/messages?message_id="+url.QueryEscape(mid)+"&disable_link_preview=true", maxAuth(), body, nil)
	}
	page, err := strconv.Atoi(pageToken)
	if err != nil || page < 0 {
		return fmt.Errorf("invalid details page")
	}
	pages := maxStepPages(step.Text)
	if len(pages) == 0 {
		pages = []string{"Нет вывода."}
	}
	if page >= len(pages) {
		page = len(pages) - 1
	}
	var rows [][]map[string]string
	var row []map[string]string
	if page > 0 {
		row = append(row, map[string]string{"type": "callback", "text": "← Назад", "payload": "step:" + toolCallID + ":" + strconv.Itoa(page-1)})
	}
	if page+1 < len(pages) {
		row = append(row, map[string]string{"type": "callback", "text": "Дальше →", "payload": "step:" + toolCallID + ":" + strconv.Itoa(page+1)})
	}
	if len(row) > 0 {
		rows = append(rows, row)
	}
	rows = append(rows, []map[string]string{{"type": "callback", "text": "Скрыть", "payload": "step:" + toolCallID + ":card"}})
	body := map[string]any{
		"text":        fmt.Sprintf("⚙️ %s\n\n%s\n\nСтраница %d/%d", step.Title, pages[page], page+1, len(pages)),
		"attachments": []any{map[string]any{"type": "inline_keyboard", "payload": map[string]any{"buttons": rows}}},
	}
	if err := client.JSON(ctx, "PUT", a.base+"/messages?message_id="+url.QueryEscape(mid)+"&disable_link_preview=true", maxAuth(), body, nil); err != nil {
		return err
	}
	if callbackID != "" {
		return client.JSON(ctx, "POST", a.base+"/answers?callback_id="+url.QueryEscape(callbackID), maxAuth(), map[string]string{"notification": ""}, nil)
	}
	return nil
}

func maxStepPages(text string) []string {
	if strings.TrimSpace(text) == "" {
		return nil
	}
	runes := []rune(text)
	var pages []string
	for len(runes) > 0 {
		end := min(len(runes), maxStepPageText)
		pages = append(pages, string(runes[:end]))
		runes = runes[end:]
	}
	return pages
}
