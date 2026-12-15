package main

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"net/url"
	"strconv"
	"strings"
	"unicode/utf16"
	"unicode/utf8"

	"github.com/EvilFreelancer/coddy-agent/sdk/messenger"
	"github.com/coddy-project/coddy-extentions/messenger-extensions/internal/wire"
)

const (
	maxStepsPerTurn    = 12
	maxStepCardText    = 3500
	maxStepPreviewText = 500
	maxStepPageText    = 2000
	maxStepDetailsKey  = "max-step-details-v2"
	maxStepCacheBytes  = 64 << 10
	maxStepCacheCards  = 24
)

func (a *maxAdapter) Step(ctx context.Context, client *messenger.Client, request messenger.StepRequest) (messenger.StepResponse, error) {
	a.init(client)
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
	} else {
		var overflow string
		if err := client.KVGet(ctx, "max-step-overflow:"+request.TurnID, &overflow); err != nil {
			return messenger.StepResponse{}, err
		}
		if request.MessageKey != "" && request.MessageKey == overflow {
			return messenger.StepResponse{MessageKey: request.MessageKey}, nil
		}
		if request.MessageKey == "" {
			var count int
			if err := client.KVGet(ctx, "max-step-count:"+request.TurnID, &count); err != nil {
				return messenger.StepResponse{}, err
			}
			if count > maxStepsPerTurn {
				return messenger.StepResponse{}, nil
			}
		}
	}
	body := map[string]any{
		"text": maxStepText(request.Step),
		"attachments": []any{map[string]any{"type": "inline_keyboard", "payload": map[string]any{
			"buttons": []any{[]map[string]string{{"type": "callback", "text": "Подробности", "payload": "step:" + request.Step.ToolCallID + ":0"}}},
		}}},
	}
	mid := request.MessageKey
	if mid == "" {
		response, err := a.sendMessage(ctx, client, request.Peer, request.Conversation, body)
		if err != nil {
			return messenger.StepResponse{}, err
		}
		mid = response.MessageKey
	} else {
		query := url.Values{"message_id": {mid}, "disable_link_preview": {"true"}}
		if err := wire.JSON(ctx, client, "PUT", a.base+"/messages?"+query.Encode(), maxAuth(), body, nil); err != nil {
			return messenger.StepResponse{}, err
		}
	}
	if mid != "" {
		if err := saveMAXStep(ctx, client, mid, request.Step); err != nil {
			return messenger.StepResponse{}, err
		}
	}
	return messenger.StepResponse{MessageKey: mid}, nil
}

type maxSavedStep struct {
	MessageHash [sha256.Size]byte `json:"message_hash"`
	Step        messenger.Step    `json:"step"`
}

func saveMAXStep(ctx context.Context, client *messenger.Client, mid string, step messenger.Step) error {
	var saved []maxSavedStep
	if err := client.KVGet(ctx, maxStepDetailsKey, &saved); err != nil {
		return err
	}
	hash := sha256.Sum256([]byte(mid))
	kept := saved[:0]
	for _, current := range saved {
		if current.MessageHash != hash {
			kept = append(kept, current)
		}
	}
	step.Text = limitMAXStepField(step.Text, 8<<10)
	step.Title = limitMAXStepField(step.Title, 512)
	step.Name = limitMAXStepField(step.Name, 512)
	kept = append(kept, maxSavedStep{MessageHash: hash, Step: step})
	kept = kept[max(0, len(kept)-maxStepCacheCards):]
	for len(kept) > 0 {
		data, err := json.Marshal(kept)
		if err != nil {
			return err
		}
		if len(data) <= maxStepCacheBytes {
			return client.KVPut(ctx, maxStepDetailsKey, json.RawMessage(data))
		}
		kept = kept[1:]
	}
	return nil
}

func limitMAXStepField(text string, limit int) string {
	if len(text) <= limit {
		return text
	}
	end := limit - len("…")
	for !utf8.RuneStart(text[end]) {
		end--
	}
	return text[:end] + "…"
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
		if err := wire.JSON(ctx, client, "PUT", a.base+"/messages?"+query.Encode(), maxAuth(), body, nil); err != nil {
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
	if budget <= 0 {
		return ""
	}
	prefix, units := text, 0
	for i, r := range text {
		units += utf16.RuneLen(r)
		if units > budget {
			prefix = text[:i]
			break
		}
	}
	if len(prefix) == len(text) && len(utf16.Encode([]rune(quietMAXLinks(text)))) <= budget {
		return text
	}
	// Host-name escaping can add UTF-16 units. Search only the prefix that
	// fits before escaping, and keep only candidates whose rendered form fits.
	runes := []rune(prefix)
	best := "…"
	for low, high := 1, len(runes); low <= high; {
		mid := low + (high-low)/2
		candidate := string(runes[:mid]) + "…"
		if len(utf16.Encode([]rune(quietMAXLinks(candidate)))) <= budget {
			best = candidate
			low = mid + 1
		} else {
			high = mid - 1
		}
	}
	return best
}

func (a *maxAdapter) showStepDetails(ctx context.Context, client *messenger.Client, update maxUpdate, toolCallID, pageToken string) error {
	mid := update.MessageID
	if mid == "" {
		var message maxMessage
		if err := json.Unmarshal(update.Message, &message); err == nil {
			mid = message.Body.Mid
		}
	}
	if mid == "" {
		return errMalformedUpdate
	}
	var saved []maxSavedStep
	if err := client.KVGet(ctx, maxStepDetailsKey, &saved); err != nil {
		return err
	}
	hash := sha256.Sum256([]byte(mid))
	var step messenger.Step
	for _, current := range saved {
		if current.MessageHash == hash {
			step = current.Step
			break
		}
	}
	if step.ToolCallID == "" || step.ToolCallID != toolCallID {
		return errMalformedUpdate
	}
	if pageToken == "card" {
		body := map[string]any{
			"text": maxStepText(step),
			"attachments": []any{map[string]any{"type": "inline_keyboard", "payload": map[string]any{
				"buttons": []any{[]map[string]string{{"type": "callback", "text": "Подробности", "payload": "step:" + toolCallID + ":0"}}},
			}}},
		}
		return wire.JSON(ctx, client, "PUT", a.base+"/messages?message_id="+url.QueryEscape(mid)+"&disable_link_preview=true", maxAuth(), body, nil)
	}
	page, err := strconv.Atoi(pageToken)
	if err != nil || page < 0 {
		return errMalformedUpdate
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
	return wire.JSON(ctx, client, "PUT", a.base+"/messages?message_id="+url.QueryEscape(mid)+"&disable_link_preview=true", maxAuth(), body, nil)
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
