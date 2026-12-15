package main

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"

	"github.com/EvilFreelancer/coddy-agent/sdk/messenger"
	"github.com/coddy-project/coddy-extentions/messenger-extensions/internal/wire"
)

const (
	expressTokenKey          = "express-token"
	expressWebhookLimit      = 2 << 20
	expressAttachmentWarning = "[Attachment could not be downloaded.]"
)

// BotX requires a data URI. The host's streaming JSON marker cannot add a
// prefix, so keep the inline base64 body below the host's 4 MiB JSON limit.
const expressFileLimit = 2 << 20

type expressAdapter struct{}

func (a *expressAdapter) Serve(ctx context.Context, client *messenger.Client) error {
	for {
		cancelled, err := client.Sleep(ctx, 30000)
		if err != nil || cancelled {
			return err
		}
	}
}

type expressCallback struct {
	SyncID      string `json:"sync_id"`
	BotID       string `json:"bot_id"`
	GroupChatID string `json:"group_chat_id"`
	ChatType    string `json:"chat_type"`
	Command     string `json:"command"`
	Body        string `json:"body"`
	From        struct {
		UserHUID string `json:"user_huid"`
		Username string `json:"username"`
		IsAdmin  bool   `json:"is_admin"`
	} `json:"from"`
	Attachments []struct {
		Type     string `json:"type"`
		FileName string `json:"file_name"`
		Data     string `json:"data"`
		URL      string `json:"url"`
		MIME     string `json:"mime_type"`
	} `json:"attachments"`
	ReplyTo *struct {
		Body        string `json:"body"`
		Attachments []struct {
			Type     string `json:"type"`
			FileName string `json:"file_name"`
			Data     string `json:"data"`
			URL      string `json:"url"`
			MIME     string `json:"mime_type"`
		} `json:"attachments"`
	} `json:"reply_to"`
}

func (a *expressAdapter) Webhook(ctx context.Context, client *messenger.Client, request messenger.WebhookRequest) (messenger.WebhookResponse, error) {
	var body []byte
	var err error
	if request.BodyHandle != "" {
		body, err = client.ReadBlob(ctx, request.BodyHandle, expressWebhookLimit)
	} else {
		body, err = base64.StdEncoding.DecodeString(request.Base64)
	}
	if err != nil {
		return messenger.WebhookResponse{}, err
	}
	var callback expressCallback
	if err := json.Unmarshal(body, &callback); err != nil {
		return messenger.WebhookResponse{Status: 400, Data: json.RawMessage(`{"status":"error"}`)}, nil
	}
	peer := messenger.Peer{
		ChatID: callback.GroupChatID, UserID: callback.From.UserHUID, TargetID: callback.GroupChatID,
		Display: callback.From.Username, IsGroup: callback.ChatType == "group_chat", IsAdmin: callback.From.IsAdmin,
	}
	if strings.TrimSpace(callback.Body) == "/stop" {
		if err := client.StopMessage(ctx, peer, callback.SyncID); err != nil {
			return messenger.WebhookResponse{}, err
		}
		return messenger.WebhookResponse{Data: json.RawMessage(`{"status":"ok"}`)}, nil
	}
	delivery := messenger.Delivery{
		Peer: peer, Async: true,
		Message: messenger.IncomingMessage{Key: callback.SyncID, Text: callback.Body},
	}
	failed := false
	for _, attachment := range callback.Attachments {
		if downloaded, err := a.download(ctx, client, attachment.Type, attachment.FileName, attachment.Data, attachment.URL, attachment.MIME); err == nil {
			delivery.Message.Attachments = append(delivery.Message.Attachments, downloaded)
		} else {
			failed = true
		}
	}
	if failed {
		delivery.Message.Text = expressWarnAttachment(delivery.Message.Text)
	}
	if callback.ReplyTo != nil {
		failed = false
		delivery.Message.ReplyTo = &messenger.MessageRef{Text: callback.ReplyTo.Body}
		for _, attachment := range callback.ReplyTo.Attachments {
			if downloaded, err := a.download(ctx, client, attachment.Type, attachment.FileName, attachment.Data, attachment.URL, attachment.MIME); err == nil {
				delivery.Message.ReplyTo.Attachments = append(delivery.Message.ReplyTo.Attachments, downloaded)
			} else {
				failed = true
			}
		}
		if failed {
			delivery.Message.ReplyTo.Text = expressWarnAttachment(delivery.Message.ReplyTo.Text)
		}
	}
	if _, err := client.Deliver(ctx, delivery); err != nil {
		return messenger.WebhookResponse{}, err
	}
	return messenger.WebhookResponse{Data: json.RawMessage(`{"status":"ok"}`)}, nil
}

func expressWarnAttachment(text string) string {
	if text == "" {
		return expressAttachmentWarning
	}
	return text + "\n\n" + expressAttachmentWarning
}

func (a *expressAdapter) download(ctx context.Context, client *messenger.Client, kind, name, data, address, mime string) (messenger.Attachment, error) {
	if kind == "" {
		kind = "document"
	}
	if data != "" {
		_, encoded, found := strings.Cut(data, ",")
		if !found {
			return messenger.Attachment{}, errors.New("attachment is not a data URI")
		}
		decoded, err := base64.StdEncoding.DecodeString(encoded)
		if err != nil {
			return messenger.Attachment{}, err
		}
		handle, err := client.CreateBlob(ctx, name, mime, decoded)
		if err == nil && handle == "" {
			err = errors.New("attachment blob has no handle")
		}
		return messenger.Attachment{Kind: kind, Name: name, MIME: mime, Handle: handle, Size: int64(len(decoded))}, err
	}
	if !expressMediaURL(client, address) {
		return messenger.Attachment{}, errors.New("untrusted attachment URL")
	}
	response, err := client.Fetch(ctx, messenger.FetchRequest{URL: address, ResponseBody: "handle", TimeoutMS: 120000})
	if err != nil || response.Status != http.StatusOK || response.Handle == "" {
		if response.Handle != "" {
			client.ReleaseBlob(ctx, response.Handle)
		}
		return messenger.Attachment{}, errors.New("attachment download failed")
	}
	return messenger.Attachment{Kind: kind, Name: name, MIME: mime, Handle: response.Handle, Size: response.Size}, nil
}

func expressMediaURL(client *messenger.Client, address string) bool {
	hosts := client.Setting("trusted_media_hosts")
	if strings.TrimSpace(hosts) == "" {
		platform, err := url.Parse(client.Setting("base_url"))
		if err != nil {
			return false
		}
		hosts = platform.Hostname()
	}
	return wire.TrustedMediaURL(address, hosts)
}

func expressRefreshToken(ctx context.Context, client *messenger.Client, base string) (string, error) {
	botID := client.Setting("bot_id")
	signature, err := client.HMAC(ctx, "EXPRESS_SECRET_KEY", []byte(botID), "hex_upper")
	if err != nil {
		return "", err
	}
	var response struct {
		Status string `json:"status"`
		Result string `json:"result"`
	}
	address := fmt.Sprintf("%s/api/v2/botx/bots/%s/token?signature=%s", base, url.PathEscape(botID), url.QueryEscape(signature))
	if err := client.JSON(ctx, "GET", address, nil, nil, &response); err != nil {
		return "", err
	}
	if response.Status != "ok" || response.Result == "" {
		return "", errors.New("BotX token request failed")
	}
	return response.Result, client.KVPut(ctx, expressTokenKey, response.Result)
}

func expressSend(ctx context.Context, client *messenger.Client, body any) (messenger.SendResponse, error) {
	base := strings.TrimRight(client.Setting("base_url"), "/")
	address := base + "/api/v4/botx/notifications/direct"
	var token string
	if err := client.KVGet(ctx, expressTokenKey, &token); err != nil {
		return messenger.SendResponse{}, err
	}
	for attempt := range 2 {
		if token == "" {
			var err error
			token, err = expressRefreshToken(ctx, client, base)
			if err != nil {
				return messenger.SendResponse{}, err
			}
		}
		var response struct {
			Status string `json:"status"`
			Result struct {
				SyncID string `json:"sync_id"`
			} `json:"result"`
		}
		err := wire.JSON(ctx, client, "POST", address, map[string]string{"Authorization": "Bearer " + token}, body, &response)
		if err != nil {
			var failure *messenger.Failure
			if !errors.As(err, &failure) || failure.Code != "http_401" {
				return messenger.SendResponse{}, err
			}
			// There is no KV delete in the messenger SDK. An empty value is a cache miss.
			if clearErr := client.KVPut(ctx, expressTokenKey, ""); clearErr != nil {
				return messenger.SendResponse{}, errors.Join(err, clearErr)
			}
			if attempt == 1 {
				return messenger.SendResponse{}, err
			}
			token = ""
			continue
		}
		if response.Status != "ok" || response.Result.SyncID == "" {
			return messenger.SendResponse{}, errors.New("BotX send did not return an accepted notification")
		}
		return messenger.SendResponse{MessageKey: response.Result.SyncID}, nil
	}
	return messenger.SendResponse{}, errors.New("BotX authorization failed")
}

func (a *expressAdapter) Send(ctx context.Context, client *messenger.Client, request messenger.SendRequest) (messenger.SendResponse, error) {
	return expressSend(ctx, client, map[string]any{
		"group_chat_id": expressTarget(request.Peer, request.Conversation),
		"notification":  map[string]any{"status": "ok", "body": request.Text},
	})
}

func expressTarget(peer messenger.Peer, conversation string) string {
	if peer.TargetID != "" {
		return peer.TargetID
	}
	if peer.ChatID != "" {
		return peer.ChatID
	}
	if peer.UserID != "" {
		return peer.UserID
	}
	return strings.TrimPrefix(strings.TrimPrefix(conversation, "chat:"), "user:")
}

func (a *expressAdapter) SendFile(ctx context.Context, client *messenger.Client, request messenger.FileRequest) (messenger.SendResponse, error) {
	if request.Size > expressFileLimit {
		return messenger.SendResponse{}, errors.New("BotX file exceeds the 2 MiB data URI limit")
	}
	data, err := client.ReadBlob(ctx, request.Handle, expressFileLimit)
	if err != nil {
		return messenger.SendResponse{}, err
	}
	if request.MIME == "" {
		request.MIME = "application/octet-stream"
	}
	return expressSend(ctx, client, map[string]any{
		"group_chat_id": expressTarget(request.Peer, request.Conversation),
		"file": map[string]any{
			"file_name": request.Name,
			"data":      "data:" + request.MIME + ";base64," + base64.StdEncoding.EncodeToString(data),
		},
	})
}
