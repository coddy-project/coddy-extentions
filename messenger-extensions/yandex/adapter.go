package main

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"strconv"
	"strings"

	"github.com/EvilFreelancer/coddy-agent/sdk/messenger"
	"github.com/coddy-project/coddy-extentions/messenger-extensions/internal/wire"
)

type yandexAdapter struct{ offset int64 }

func (a *yandexAdapter) base(client *messenger.Client) string {
	if base := strings.TrimRight(client.Setting("base_url"), "/"); base != "" {
		return base
	}
	return "https://botapi.messenger.yandex.net"
}

func (a *yandexAdapter) headers() map[string]string {
	return map[string]string{"Authorization": "OAuth ${YANDEX_OAUTH_TOKEN}"}
}

func (a *yandexAdapter) Serve(ctx context.Context, client *messenger.Client) error {
	if err := client.KVGet(ctx, "yandex-offset", &a.offset); err != nil {
		return err
	}
	for {
		var response yandexUpdates
		address := fmt.Sprintf("%s/bot/v1/messages/getUpdates/?limit=100&offset=%d&timeout=25", a.base(client), a.offset)
		err := client.JSON(ctx, "GET", address, a.headers(), nil, &response)
		if err == nil && !response.OK {
			err = errors.New("yandex poll returned ok=false")
		}
		if err != nil {
			cancelled, sleepErr := client.Sleep(ctx, 1000)
			if sleepErr != nil || cancelled {
				if cancelled && sleepErr == nil {
					sleepErr = context.Canceled
				}
				return errors.Join(err, sleepErr)
			}
			continue
		}
		for _, update := range response.Updates {
			if err := a.deliver(ctx, client, update); err != nil {
				return err
			}
			if update.ID >= a.offset {
				a.offset = update.ID + 1
				if err := client.KVPut(ctx, "yandex-offset", a.offset); err != nil {
					return err
				}
			}
		}
	}
}

type yandexUpdates struct {
	OK      bool           `json:"ok"`
	Updates []yandexUpdate `json:"updates"`
}

type yandexUpdate struct {
	ID        int64          `json:"update_id"`
	MessageID int64          `json:"message_id"`
	Text      string         `json:"text"`
	Chat      yandexChat     `json:"chat"`
	From      yandexUser     `json:"from"`
	File      *yandexFile    `json:"file"`
	Images    [][]yandexFile `json:"images"`
	Reply     *yandexUpdate  `json:"reply_message"`
}

type yandexChat struct {
	ID   string `json:"id"`
	Type string `json:"type"`
}

type yandexUser struct {
	ID          string `json:"id"`
	DisplayName string `json:"display_name"`
	Login       string `json:"login"`
	Robot       bool   `json:"robot"`
}

type yandexFile struct {
	ID     string `json:"id"`
	FileID string `json:"file_id"`
	Name   string `json:"name"`
	Size   int64  `json:"size"`
	MIME   string `json:"mime_type"`
}

func (a *yandexAdapter) deliver(ctx context.Context, client *messenger.Client, update yandexUpdate) error {
	if update.From.Robot {
		return nil
	}
	peer := messenger.Peer{
		ChatID: update.Chat.ID, UserID: update.From.ID, TargetID: update.Chat.ID,
		Display: update.From.DisplayName, IsGroup: update.Chat.Type != "private",
	}
	if strings.TrimSpace(update.Text) == "/stop" {
		return client.StopMessage(ctx, peer, strconv.FormatInt(update.ID, 10))
	}
	delivery := messenger.Delivery{
		Peer: peer, Async: true,
		Message: messenger.IncomingMessage{Key: strconv.FormatInt(update.ID, 10), Text: update.Text},
	}
	if update.Reply != nil {
		delivery.Message.ReplyTo = &messenger.MessageRef{Key: strconv.FormatInt(update.Reply.MessageID, 10), Text: update.Reply.Text}
	}
	var handles []string
	download := func(file yandexFile, kind string, attachments *[]messenger.Attachment) error {
		att, err := a.download(ctx, client, file, kind)
		if errors.Is(err, wire.ErrUnavailable) {
			delivery.Message.Text += "\n[Attachment unavailable]"
			return nil
		}
		if err != nil {
			for _, handle := range handles {
				client.ReleaseBlob(ctx, handle)
			}
			return err
		}
		handles = append(handles, att.Handle)
		*attachments = append(*attachments, att)
		return nil
	}
	for _, msg := range []*yandexUpdate{update.Reply, &update} {
		if msg == nil {
			continue
		}
		attachments := &delivery.Message.Attachments
		if msg == update.Reply {
			attachments = &delivery.Message.ReplyTo.Attachments
		}
		if msg.File != nil {
			if err := download(*msg.File, "document", attachments); err != nil {
				return err
			}
		}
		for _, versions := range msg.Images {
			if len(versions) == 0 {
				continue
			}
			file := versions[len(versions)-1]
			if strings.TrimSpace(file.Name) == "" {
				file.Name = "image.jpg"
			}
			if err := download(file, "image", attachments); err != nil {
				return err
			}
		}
	}
	_, err := client.Deliver(ctx, delivery)
	return err
}

func (a *yandexAdapter) download(ctx context.Context, client *messenger.Client, file yandexFile, kind string) (messenger.Attachment, error) {
	id := file.ID
	if id == "" {
		id = file.FileID
	}
	name := file.Name
	if name == "" {
		name = "file.bin"
	}
	response, err := client.Fetch(ctx, messenger.FetchRequest{
		URL:     a.base(client) + "/bot/v1/messages/getFile?file_id=" + url.QueryEscape(id),
		Headers: a.headers(), ResponseBody: "handle", TimeoutMS: 120000,
	})
	if err != nil {
		return messenger.Attachment{}, err
	}
	if response.Status != 200 {
		client.ReleaseBlob(ctx, response.Handle)
		return messenger.Attachment{}, wire.DownloadError(response.Status)
	}
	mime := file.MIME
	if values := response.Headers["Content-Type"]; len(values) > 0 {
		mime = strings.Split(values[0], ";")[0]
	}
	return messenger.Attachment{Kind: kind, Name: name, MIME: mime, Handle: response.Handle, Size: response.Size}, nil
}

func yandexTarget(peer messenger.Peer, conversation string) map[string]string {
	if peer.TargetID != "" {
		return map[string]string{"chat_id": peer.TargetID}
	}
	if peer.IsGroup {
		return map[string]string{"chat_id": peer.ChatID}
	}
	if peer.UserID != "" {
		return map[string]string{"user_id": peer.UserID}
	}
	if strings.HasPrefix(conversation, "user:") {
		return map[string]string{"user_id": strings.TrimPrefix(conversation, "user:")}
	}
	return map[string]string{"chat_id": strings.TrimPrefix(conversation, "chat:")}
}

func (a *yandexAdapter) Send(ctx context.Context, client *messenger.Client, request messenger.SendRequest) (messenger.SendResponse, error) {
	body := map[string]any{"text": request.Text, "payload_id": request.Key}
	for key, value := range yandexTarget(request.Peer, request.Conversation) {
		body[key] = value
	}
	if request.ReplyTo != "" {
		if id, err := strconv.ParseInt(request.ReplyTo, 10, 64); err == nil {
			body["reply_message_id"] = id
		}
	}
	var response struct {
		OK        *bool `json:"ok"`
		MessageID int64 `json:"message_id"`
	}
	err := wire.JSON(ctx, client, "POST", a.base(client)+"/bot/v1/messages/sendText/", a.headers(), body, &response)
	if err != nil {
		return messenger.SendResponse{}, err
	}
	if (response.OK != nil && !*response.OK) || response.MessageID <= 0 {
		return messenger.SendResponse{}, errors.New("yandex send failed or returned no message ID")
	}
	return messenger.SendResponse{MessageKey: strconv.FormatInt(response.MessageID, 10)}, nil
}

func (a *yandexAdapter) SendFile(ctx context.Context, client *messenger.Client, request messenger.FileRequest) (messenger.SendResponse, error) {
	parts := []messenger.FetchPart{{Name: "document", Handle: request.Handle, Filename: request.Name, MIME: request.MIME}}
	for key, value := range yandexTarget(request.Peer, request.Conversation) {
		parts = append(parts, messenger.FetchPart{Name: key, Value: value})
	}
	response, err := client.Fetch(ctx, messenger.FetchRequest{
		URL: a.base(client) + "/bot/v1/messages/sendFile/", Method: "POST", Headers: a.headers(), Multipart: parts, TimeoutMS: 120000,
	})
	if err != nil {
		return messenger.SendResponse{}, err
	}
	var result struct {
		OK        *bool `json:"ok"`
		MessageID int64 `json:"message_id"`
	}
	if response.Base64 != "" {
		if err := jsonUnmarshalBase64(response.Base64, &result); err != nil {
			return messenger.SendResponse{}, err
		}
	}
	if response.Status < 200 || response.Status >= 300 {
		return messenger.SendResponse{}, fmt.Errorf("sendFile returned HTTP %d", response.Status)
	}
	if (result.OK != nil && !*result.OK) || result.MessageID <= 0 {
		return messenger.SendResponse{}, errors.New("yandex sendFile failed or returned no message ID")
	}
	return messenger.SendResponse{MessageKey: strconv.FormatInt(result.MessageID, 10)}, nil
}

func (a *yandexAdapter) Typing(ctx context.Context, client *messenger.Client, conversation string, active bool) error {
	if !active {
		return nil
	}
	body := yandexTarget(messenger.Peer{}, conversation)
	return wire.JSON(ctx, client, "POST", a.base(client)+"/bot/v1/messages/sendTyping/", a.headers(), body, nil)
}

func jsonUnmarshalBase64(encoded string, target any) error {
	data, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		return err
	}
	return json.Unmarshal(data, target)
}
