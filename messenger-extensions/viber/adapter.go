package main

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"

	"github.com/EvilFreelancer/coddy-agent/sdk/messenger"
	"github.com/coddy-project/coddy-extentions/messenger-extensions/internal/wire"
)

const (
	viberPlatformHost      = "chatapi.viber.com"
	viberWebhookLimit      = 2 << 20
	viberAttachmentWarning = "[Attachment could not be downloaded.]"
)

type viberAdapter struct{}

func (a *viberAdapter) Serve(ctx context.Context, client *messenger.Client) error {
	for {
		cancelled, err := client.Sleep(ctx, 30000)
		if err != nil || cancelled {
			return err
		}
	}
}

type viberCallback struct {
	Event   string       `json:"event"`
	Token   int64        `json:"message_token"`
	Sender  viberUser    `json:"sender"`
	User    viberUser    `json:"user"`
	Message viberMessage `json:"message"`
}

type viberUser struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Avatar string `json:"avatar"`
}

type viberMessage struct {
	Type     string        `json:"type"`
	Text     string        `json:"text"`
	Media    string        `json:"media"`
	FileName string        `json:"file_name"`
	FileSize int64         `json:"file_size"`
	MIME     string        `json:"mime_type"`
	ReplyTo  *viberMessage `json:"reply_to_message"`
}

func (a *viberAdapter) Webhook(ctx context.Context, client *messenger.Client, request messenger.WebhookRequest) (messenger.WebhookResponse, error) {
	var body []byte
	var err error
	if request.BodyHandle != "" {
		body, err = client.ReadBlob(ctx, request.BodyHandle, viberWebhookLimit)
	} else {
		body, err = base64.StdEncoding.DecodeString(request.Base64)
	}
	if err != nil {
		return messenger.WebhookResponse{}, err
	}
	var callback viberCallback
	if err := json.Unmarshal(body, &callback); err != nil {
		return messenger.WebhookResponse{Status: 400, Data: json.RawMessage(`{"error":"invalid JSON"}`)}, nil
	}
	if callback.Event != "message" {
		return messenger.WebhookResponse{Data: json.RawMessage(`{"status":0}`)}, nil
	}
	user := callback.Sender
	if user.ID == "" {
		user = callback.User
	}
	peer := messenger.Peer{ChatID: user.ID, UserID: user.ID, TargetID: user.ID, Display: user.Name}
	if strings.TrimSpace(callback.Message.Text) == "/stop" {
		if err := client.StopMessage(ctx, peer, fmt.Sprint(callback.Token)); err != nil {
			return messenger.WebhookResponse{}, err
		}
		return messenger.WebhookResponse{Data: json.RawMessage(`{"status":0}`)}, nil
	}
	delivery := messenger.Delivery{
		Peer: peer, Async: true,
		Message: messenger.IncomingMessage{Key: fmt.Sprint(callback.Token)},
	}
	delivery.Message.Text, delivery.Message.Attachments = a.messageContent(ctx, client, callback.Message)
	if callback.Message.ReplyTo != nil {
		text, attachments := a.messageContent(ctx, client, *callback.Message.ReplyTo)
		delivery.Message.ReplyTo = &messenger.MessageRef{Text: text, Attachments: attachments}
	}
	if _, err := client.Deliver(ctx, delivery); err != nil {
		return messenger.WebhookResponse{}, err
	}
	return messenger.WebhookResponse{Data: json.RawMessage(`{"status":0}`)}, nil
}

func (a *viberAdapter) messageContent(ctx context.Context, client *messenger.Client, message viberMessage) (string, []messenger.Attachment) {
	switch message.Type {
	case "text", "url":
		return message.Text, nil
	case "picture", "video", "file", "sticker":
	default:
		if message.Media == "" {
			return message.Text, nil
		}
	}
	attachments := a.download(ctx, client, message)
	if len(attachments) != 0 {
		return message.Text, attachments
	}
	if message.Text == "" {
		return viberAttachmentWarning, nil
	}
	return message.Text + "\n\n" + viberAttachmentWarning, nil
}

func (a *viberAdapter) download(ctx context.Context, client *messenger.Client, message viberMessage) []messenger.Attachment {
	if !viberMediaURL(client, message.Media) {
		return nil
	}
	response, err := client.Fetch(ctx, messenger.FetchRequest{URL: message.Media, ResponseBody: "handle", TimeoutMS: 120000})
	if err != nil || response.Status != http.StatusOK || response.Handle == "" {
		if response.Handle != "" {
			client.ReleaseBlob(ctx, response.Handle)
		}
		return nil
	}
	kind := "document"
	switch message.Type {
	case "picture":
		kind = "image"
	case "video":
		kind = "video"
	}
	name := message.FileName
	if name == "" {
		name = "file.bin"
	}
	mime := message.MIME
	if values := response.Headers["Content-Type"]; len(values) > 0 {
		mime = strings.Split(values[0], ";")[0]
	}
	return []messenger.Attachment{{Kind: kind, Name: name, MIME: mime, Handle: response.Handle, Size: response.Size}}
}

func viberMediaURL(client *messenger.Client, address string) bool {
	hosts := client.Setting("trusted_media_hosts")
	if strings.TrimSpace(hosts) == "" {
		hosts = viberPlatformHost
	}
	return wire.TrustedMediaURL(address, hosts)
}

func (a *viberAdapter) Send(ctx context.Context, client *messenger.Client, request messenger.SendRequest) (messenger.SendResponse, error) {
	body := map[string]any{"receiver": request.Peer.UserID, "type": "text", "text": request.Text}
	return a.send(ctx, client, body)
}

func (a *viberAdapter) SendFile(ctx context.Context, client *messenger.Client, request messenger.FileRequest) (messenger.SendResponse, error) {
	media, err := client.PublishBlob(ctx, request.Handle, 600000)
	if err != nil {
		return messenger.SendResponse{}, err
	}
	kind := request.Kind
	if kind == "" || kind == "document" {
		kind = "file"
	}
	if kind == "image" {
		kind = "picture"
	}
	body := map[string]any{
		"receiver": request.Peer.UserID, "type": kind, "media": media,
		"file_name": request.Name, "size": request.Size, "text": request.Caption,
	}
	return a.send(ctx, client, body)
}

type viberSendResult struct {
	Status *int  `json:"status"`
	Token  int64 `json:"message_token"`
}

func (a *viberAdapter) send(ctx context.Context, client *messenger.Client, body map[string]any) (messenger.SendResponse, error) {
	body["min_api_version"] = 1
	var response viberSendResult
	err := wire.JSON(ctx, client, "POST", "https://"+viberPlatformHost+"/pa/send_message", map[string]string{ //nolint:gosec // G101: named secret reference, not a credential value.
		"X-Viber-Auth-Token": "${VIBER_AUTH_TOKEN}",
	}, body, &response)
	if err != nil {
		return messenger.SendResponse{}, err
	}
	if response.Status == nil {
		return messenger.SendResponse{}, fmt.Errorf("viber send response has no status")
	}
	if *response.Status != 0 {
		return messenger.SendResponse{}, fmt.Errorf("viber send returned status %d", *response.Status)
	}
	return messenger.SendResponse{MessageKey: fmt.Sprint(response.Token)}, nil
}
