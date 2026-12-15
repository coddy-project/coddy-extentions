package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf16"

	"github.com/EvilFreelancer/coddy-agent/sdk/messenger"
	"github.com/coddy-project/coddy-extentions/messenger-extensions/internal/wire"
)

type maxAdapter struct {
	base   string
	marker int64
	admins map[string]bool
}

type maxUpdate struct {
	UpdateType string          `json:"update_type"`
	Timestamp  int64           `json:"timestamp"`
	ChatID     int64           `json:"chat_id"`
	UserID     int64           `json:"user_id"`
	MessageID  string          `json:"message_id"`
	User       *maxUser        `json:"user"`
	Message    json.RawMessage `json:"message"`
	Callback   json.RawMessage `json:"callback"`
}

type maxUser struct {
	UserID    int64  `json:"user_id"`
	FirstName string `json:"first_name"`
	LastName  string `json:"last_name"`
	Username  string `json:"username"`
	Name      string `json:"name"`
	IsBot     bool   `json:"is_bot"`
}

type maxMessage struct {
	Sender    maxUser `json:"sender"`
	Recipient struct {
		UserID   int64  `json:"user_id"`
		ChatID   int64  `json:"chat_id"`
		ChatType string `json:"chat_type"`
	} `json:"recipient"`
	Timestamp int64 `json:"timestamp"`
	Body      struct {
		Mid         string          `json:"mid"`
		Text        string          `json:"text"`
		Attachments []maxAttachment `json:"attachments"`
	} `json:"body"`
	Link *struct {
		Type    string `json:"type"`
		Message struct {
			Mid         string          `json:"mid"`
			Text        string          `json:"text"`
			Attachments []maxAttachment `json:"attachments"`
		} `json:"message"`
	} `json:"link"`
}

type maxAttachment struct {
	Type     string `json:"type"`
	Filename string `json:"filename"`
	Size     int64  `json:"size"`
	Payload  struct {
		Token   string `json:"token"`
		URL     string `json:"url"`
		PhotoID int64  `json:"photo_id"`
	} `json:"payload"`
}

func (u maxUser) display() string {
	if u.Name != "" {
		return u.Name
	}
	if name := strings.TrimSpace(u.FirstName + " " + u.LastName); name != "" {
		return name
	}
	if u.Username != "" {
		return "@" + strings.TrimPrefix(u.Username, "@")
	}
	return "MAX"
}

func (a *maxAdapter) init(client *messenger.Client) {
	if a.base == "" {
		a.base = strings.TrimRight(client.Setting("base_url"), "/")
		if a.base == "" {
			a.base = "https://platform-api2.max.ru"
		}
		a.admins = map[string]bool{}
		for _, id := range strings.FieldsFunc(client.Setting("admin_ids"), func(r rune) bool { return r == ',' || r == ' ' }) {
			a.admins[strings.TrimSpace(id)] = true
		}
	}
}

func (a *maxAdapter) Health(ctx context.Context, client *messenger.Client) error {
	a.init(client)
	return client.JSON(ctx, "GET", a.base+"/me", maxAuth(), nil, nil)
}

func (a *maxAdapter) refreshAdmins(ctx context.Context, client *messenger.Client) error {
	ids, err := client.Admins(ctx)
	if err != nil {
		return err
	}
	a.admins = make(map[string]bool, len(ids))
	for _, id := range ids {
		a.admins[id] = true
	}
	return nil
}

func (a *maxAdapter) Serve(ctx context.Context, client *messenger.Client) error {
	a.init(client)
	if err := a.refreshAdmins(ctx, client); err != nil {
		return err
	}
	if err := client.KVGet(ctx, "max-marker", &a.marker); err != nil {
		return err
	}
	if err := a.replayUpdates(ctx, client); err != nil {
		return err
	}
	for {
		if err := a.refreshAdmins(ctx, client); err != nil {
			return err
		}
		if err := a.retryCards(ctx, client); err != nil {
			return err
		}
		query := url.Values{"limit": {"50"}, "timeout": {"30"}}
		if a.marker > 0 {
			query.Set("marker", strconv.FormatInt(a.marker, 10))
		}
		var page struct {
			Updates []json.RawMessage `json:"updates"`
			Marker  int64             `json:"marker"`
		}
		err := client.JSON(ctx, "GET", a.base+"/updates?"+query.Encode(), maxAuth(), nil, &page)
		if err != nil {
			cancelled, sleepErr := client.Sleep(ctx, 1000)
			if sleepErr != nil || cancelled {
				return errors.Join(err, sleepErr)
			}
			continue
		}
		for _, update := range page.Updates {
			// Store the same compact bytes that are used to complete the record.
			raw, err := json.Marshal(update)
			if err != nil {
				return err
			}
			if err := queueUpdate(ctx, client, raw); err != nil {
				return err
			}
			if err := a.processUpdate(ctx, client, raw); err != nil {
				return err
			}
		}
		if page.Marker > 0 {
			a.marker = page.Marker
			if err := client.KVPut(ctx, "max-marker", a.marker); err != nil {
				return err
			}
		}
		if cancelled, err := client.Sleep(ctx, 100); err != nil || cancelled {
			return err
		}
	}
}

func (a *maxAdapter) handleUpdate(ctx context.Context, client *messenger.Client, update maxUpdate) error {
	if update.UpdateType == "message_callback" {
		return a.handleCallback(ctx, client, update)
	}
	if update.UpdateType != "message_created" {
		return nil
	}
	var message maxMessage
	if json.Unmarshal(update.Message, &message) != nil {
		return errMalformedUpdate
	}
	if message.Sender.IsBot {
		return nil
	}
	peer := a.peer(message.Sender, message.Recipient.ChatID, message.Recipient.ChatType)
	if update.User != nil && update.User.UserID != 0 {
		peer = a.peer(*update.User, message.Recipient.ChatID, message.Recipient.ChatType)
	}
	if peer.UserID == "0" || peer.IsGroup && peer.ChatID == "0" {
		return errMalformedUpdate
	}
	key := message.Body.Mid
	if key == "" {
		key = update.MessageID
	}
	if key == "" {
		key = fmt.Sprintf("%d:%d:%d", message.Recipient.ChatID, message.Sender.UserID, message.Timestamp)
	}
	if name, arguments, ok := maxCommand(message.Body.Text); ok {
		if name == "stop" && arguments == "" {
			return client.StopMessage(ctx, peer, key)
		}
		return a.command(ctx, client, peer, key, name, arguments)
	}
	if handled, err := a.answerCustom(ctx, client, peer, message.Body.Text); handled || err != nil {
		return err
	}
	delivery := messenger.Delivery{Peer: peer, Async: true, Message: messenger.IncomingMessage{Key: key, Text: message.Body.Text}}
	delivery.Message.Attachments = a.downloadAll(ctx, client, message.Body.Attachments, &delivery.Message.Text)
	if message.Link != nil && strings.EqualFold(message.Link.Type, "reply") {
		quoted := &messenger.MessageRef{Key: message.Link.Message.Mid, Text: message.Link.Message.Text}
		quoted.Attachments = a.downloadAll(ctx, client, message.Link.Message.Attachments, &quoted.Text)
		delivery.Message.ReplyTo = quoted
	}
	_, err := client.Deliver(ctx, delivery)
	return err
}

func (a *maxAdapter) peer(user maxUser, chatID int64, chatType string) messenger.Peer {
	userID := strconv.FormatInt(user.UserID, 10)
	peer := messenger.Peer{UserID: userID, Display: user.display(), IsAdmin: a.admins[userID]}
	if chatType != "" && chatType != "dialog" || chatType == "" && chatID != 0 {
		peer.ChatID = strconv.FormatInt(chatID, 10)
		peer.TargetID = "chat:" + peer.ChatID
		peer.IsGroup = true
	} else {
		peer.TargetID = "user:" + userID
	}
	return peer
}

func (a *maxAdapter) handleCallback(ctx context.Context, client *messenger.Client, update maxUpdate) error {
	var callback struct {
		CallbackID string  `json:"callback_id"`
		Payload    string  `json:"payload"`
		User       maxUser `json:"user"`
	}
	if json.Unmarshal(update.Callback, &callback) != nil {
		return errMalformedUpdate
	}
	if callback.CallbackID == "" {
		return errMalformedUpdate
	}
	var message maxMessage
	if len(update.Message) != 0 && json.Unmarshal(update.Message, &message) != nil {
		return a.ackCallback(ctx, client, callback.CallbackID)
	}
	peer := a.peer(callback.User, message.Recipient.ChatID, message.Recipient.ChatType)
	if peer.UserID == "0" && update.User != nil {
		peer = a.peer(*update.User, message.Recipient.ChatID, message.Recipient.ChatType)
	}
	if peer.UserID != "0" && (!peer.IsGroup || peer.ChatID != "0") {
		if err := a.applyCallback(ctx, client, update, peer, callback.CallbackID, callback.Payload); err != nil && !permanentUpdateError(err) {
			return err
		}
	}
	return a.ackCallback(ctx, client, callback.CallbackID)
}

func (a *maxAdapter) ackCallback(ctx context.Context, client *messenger.Client, callbackID string) error {
	return wire.JSON(ctx, client, "POST", a.base+"/answers?callback_id="+url.QueryEscape(callbackID), maxAuth(), map[string]string{"notification": ""}, nil)
}

func (a *maxAdapter) applyCallback(ctx context.Context, client *messenger.Client, update maxUpdate, peer messenger.Peer, callbackID, payload string) error {
	action, rest, _ := strings.Cut(payload, ":")
	id, value, ok := strings.Cut(rest, ":")
	if !ok || id == "" {
		return nil
	}
	switch action {
	case "command":
		return a.command(ctx, client, peer, callbackID, id, value)
	case "step":
		return a.showStepDetails(ctx, client, update, id, value)
	case "ask":
		if value == "custom" {
			return client.KVPut(ctx, maxCustomKey(peer), id)
		}
		if err := client.Answer(ctx, messenger.AskAnswer{AskID: id, Choice: value, Peer: peer}); err != nil {
			return err
		}
		return a.settleCard(ctx, client, id, a.answeredNote(ctx, client, id, value))
	}
	return nil
}

func maxCommand(text string) (string, string, bool) {
	text = strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(text), "\ufeff"))
	fields := strings.Fields(text)
	if len(fields) == 0 || !strings.HasPrefix(fields[0], "/") {
		return "", "", false
	}
	name := strings.TrimPrefix(strings.ToLower(strings.TrimPrefix(fields[0], "/")), "\ufeff")
	if name == "" {
		return "", "", false
	}
	arguments := strings.TrimSpace(strings.TrimPrefix(text, fields[0]))
	return name, arguments, true
}

func (a *maxAdapter) command(ctx context.Context, client *messenger.Client, peer messenger.Peer, key, name, arguments string) error {
	result, err := client.Command(ctx, messenger.CommandRequest{Peer: peer, Message: messenger.CommandMessage{Key: key, Name: name, Arguments: arguments}})
	if err != nil {
		return err
	}
	if result.Kind == "options" {
		return a.sendCommandOptions(ctx, client, peer, result)
	}
	if result.Text == "" {
		return nil
	}
	_, err = a.Send(ctx, client, messenger.SendRequest{Peer: peer, Key: key, Text: result.Text, Format: result.Format})
	return err
}

func (a *maxAdapter) sendCommandOptions(ctx context.Context, client *messenger.Client, peer messenger.Peer, result messenger.CommandResult) error {
	rows := make([][]map[string]string, 0, (len(result.Options)+2)/3)
	row := []map[string]string{}
	for _, option := range result.Options {
		row = append(row, map[string]string{"type": "callback", "text": clipMAXText(option.Label, 128), "payload": "command:" + result.Name + ":" + option.ID})
		if len(row) == 3 {
			rows = append(rows, row)
			row = nil
		}
	}
	if len(row) > 0 {
		rows = append(rows, row)
	}
	body := map[string]any{
		"text":        result.Text,
		"attachments": []any{map[string]any{"type": "inline_keyboard", "payload": map[string]any{"buttons": rows}}},
	}
	_, err := a.sendMessage(ctx, client, peer, "", body)
	return err
}

func maxCustomKey(peer messenger.Peer) string {
	conversation := "user:" + peer.UserID
	if peer.IsGroup {
		conversation = "chat:" + peer.ChatID
	}
	return "max-custom:" + conversation + ":" + peer.UserID
}

func (a *maxAdapter) answerCustom(ctx context.Context, client *messenger.Client, peer messenger.Peer, text string) (bool, error) {
	key := maxCustomKey(peer)
	var askID string
	if err := client.KVGet(ctx, key, &askID); err != nil || askID == "" {
		return false, err
	}
	if err := client.Answer(ctx, messenger.AskAnswer{AskID: askID, Text: text, Peer: peer}); err != nil {
		var failure *messenger.Failure
		if errors.As(err, &failure) && !failure.Transient && failure.Code == "permission_denied" {
			// This peer can never answer this card. Consume this message, but
			// don't capture future prompts for a card the peer cannot answer.
			return true, client.KVPut(ctx, key, "")
		}
		return true, err
	}
	if err := a.settleCard(ctx, client, askID, a.answeredNote(ctx, client, askID, "")); err != nil {
		return true, err
	}
	return true, client.KVPut(ctx, key, "")
}

func (a *maxAdapter) Send(ctx context.Context, client *messenger.Client, request messenger.SendRequest) (messenger.SendResponse, error) {
	a.init(client)
	text, format := maxRenderedText(request.Text, request.Format)
	body := map[string]any{"text": text}
	if format != "" {
		body["format"] = format
	}
	return a.sendMessage(ctx, client, request.Peer, request.Conversation, body)
}

func (a *maxAdapter) sendMessage(ctx context.Context, client *messenger.Client, peer messenger.Peer, conversation string, body map[string]any) (messenger.SendResponse, error) {
	query := maxTarget(peer, conversation)
	query.Set("disable_link_preview", "true")
	var response struct {
		Message struct {
			Body struct {
				Mid string `json:"mid"`
			} `json:"body"`
		} `json:"message"`
	}
	err := wire.JSON(ctx, client, "POST", a.base+"/messages?"+query.Encode(), maxAuth(), body, &response)
	return messenger.SendResponse{MessageKey: response.Message.Body.Mid}, err
}

func maxTarget(peer messenger.Peer, conversation string) url.Values {
	query := url.Values{}
	target := peer.TargetID
	if target == "" {
		if peer.IsGroup || peer.ChatID != "" && peer.ChatID != "0" {
			target = "chat:" + peer.ChatID
		} else {
			target = "user:" + peer.UserID
		}
	}
	kind, id, found := strings.Cut(target, ":")
	if !found {
		kind, id = "chat", target
	}
	switch kind {
	case "user":
		query.Set("user_id", id)
	default:
		query.Set("chat_id", id)
	}
	return query
}

func (a *maxAdapter) Edit(ctx context.Context, client *messenger.Client, request messenger.SendRequest) error {
	a.init(client)
	query := url.Values{"message_id": {request.Key}, "disable_link_preview": {"true"}}
	text, format := maxRenderedText(request.Text, request.Format)
	body := map[string]any{"text": text}
	if format != "" {
		body["format"] = format
	}
	return wire.JSON(ctx, client, "PUT", a.base+"/messages?"+query.Encode(), maxAuth(), body, nil)
}

func (a *maxAdapter) Typing(ctx context.Context, client *messenger.Client, conversation string, active bool) error {
	if !active || !strings.HasPrefix(conversation, "chat:") {
		return nil
	}
	a.init(client)
	chatID := strings.TrimPrefix(conversation, "chat:")
	return wire.JSON(ctx, client, "POST", a.base+"/chats/"+url.PathEscape(chatID)+"/actions", maxAuth(), map[string]string{"action": "typing_on"}, nil)
}

func (a *maxAdapter) Ask(ctx context.Context, client *messenger.Client, request messenger.AskRequest) error {
	a.init(client)
	rows := make([][]map[string]string, 0, (len(request.Options)+2)/3+1)
	row := []map[string]string{}
	for _, option := range request.Options {
		row = append(row, map[string]string{"type": "callback", "text": clipMAXText(option.Label, 128), "payload": "ask:" + request.AskID + ":" + option.ID})
		if len(row) == 3 {
			rows = append(rows, row)
			row = nil
		}
	}
	if len(row) > 0 {
		rows = append(rows, row)
	}
	if request.Custom {
		rows = append(rows, []map[string]string{{"type": "callback", "text": "Свой ответ", "payload": "ask:" + request.AskID + ":custom"}})
	}
	body := map[string]any{
		"text":        request.Text,
		"attachments": []any{map[string]any{"type": "inline_keyboard", "payload": map[string]any{"buttons": rows}}},
	}
	peer := messenger.Peer{TargetID: request.Conversation}
	response, err := a.sendMessage(ctx, client, peer, request.Conversation, body)
	if err != nil {
		return err
	}
	labels := make(map[string]string, len(request.Options))
	for _, option := range request.Options {
		labels[option.ID] = option.Label
	}
	if err := client.KVPut(ctx, maxCardLabelsKey(request.AskID), labels); err != nil {
		return err
	}
	if response.MessageKey != "" {
		return client.KVPut(ctx, maxCardKey(request.AskID), response.MessageKey)
	}
	return nil
}

func maxCardKey(askID string) string { return "max-card:" + askID }

func (a *maxAdapter) settleCard(ctx context.Context, client *messenger.Client, askID, note string) error {
	if err := client.KVPut(ctx, maxCardNoteKey(askID), note); err != nil {
		return err
	}
	if err := addPendingCard(ctx, client, askID); err != nil {
		return err
	}
	return a.settleCardOnce(ctx, client, askID)
}

func (a *maxAdapter) AskCancel(ctx context.Context, client *messenger.Client, _, askID string) error {
	a.init(client)
	return a.settleCard(ctx, client, askID, "Больше не жду.")
}

func (a *maxAdapter) Measure(_ context.Context, _ *messenger.Client, request messenger.SendRequest) (int, error) {
	return len(utf16.Encode([]rune(quietMAXLinks(request.Text)))), nil
}

func maxRenderedText(text, format string) (string, string) {
	text = quietMAXLinks(text)
	switch format {
	case "reasoning":
		return "💭 " + text, "markdown"
	case "markdown", "html":
		return text, format
	default:
		// MAX accepts only markdown and html; an absent format is plain text.
		return text, ""
	}
}

func maxAuth() map[string]string {
	return map[string]string{"Authorization": "${MAX_BOT_TOKEN}"}
}

var (
	maxLinkSpan = regexp.MustCompile(`https?://[^\s]+`)
	maxHostish  = regexp.MustCompile(`([\p{L}\p{N}][\p{L}\p{N}_-]*)\.([\p{L}]{2,})(\b|/)`)
)

func quietMAXLinks(text string) string {
	if !strings.Contains(text, ".") {
		return text
	}
	var out strings.Builder
	last := 0
	for _, span := range maxLinkSpan.FindAllStringIndex(text, -1) {
		out.WriteString(defuseMAXHosts(text[last:span[0]]))
		out.WriteString(text[span[0]:span[1]])
		last = span[1]
	}
	out.WriteString(defuseMAXHosts(text[last:]))
	return out.String()
}

func defuseMAXHosts(part string) string {
	for strings.Contains(part, ".") {
		out := maxHostish.ReplaceAllString(part, "${1}.\u200b${2}${3}")
		if out == part {
			return part
		}
		part = out
	}
	return part
}
