package main

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"strings"

	"github.com/EvilFreelancer/coddy-agent/sdk/messenger"
	"github.com/coddy-project/coddy-extentions/messenger-extensions/internal/wire"
)

type vkTeamsAdapter struct{ lastEventID int64 }

func (a *vkTeamsAdapter) base(client *messenger.Client) string {
	if base := strings.TrimRight(client.Setting("base_url"), "/"); base != "" {
		return base
	}
	return "https://api.myteam.mail.ru"
}

func (a *vkTeamsAdapter) Serve(ctx context.Context, client *messenger.Client) error {
	if err := client.KVGet(ctx, "vkteams-last-event", &a.lastEventID); err != nil {
		return err
	}
	for {
		var response struct {
			OK     bool `json:"ok"`
			Events []struct {
				EventID int64            `json:"eventId"`
				Type    string           `json:"type"`
				Payload vkMessagePayload `json:"payload"`
			} `json:"events"`
		}
		address := fmt.Sprintf("%s/events/get?lastEventId=%d&pollTime=25&token=${VK_TEAMS_TOKEN}", a.base(client), a.lastEventID)
		err := client.JSON(ctx, "GET", address, nil, nil, &response)
		if err == nil && !response.OK {
			err = errors.New("VK Teams poll returned ok=false")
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
		for _, event := range response.Events {
			if event.Type == "newMessage" {
				if err := a.deliver(ctx, client, event.Payload); err != nil {
					return err
				}
			}
			if event.EventID >= a.lastEventID {
				a.lastEventID = event.EventID + 1
				if err := client.KVPut(ctx, "vkteams-last-event", a.lastEventID); err != nil {
					return err
				}
			}
		}
	}
}

type vkMessagePayload struct {
	MsgID string `json:"msgId"`
	Text  string `json:"text"`
	Chat  struct {
		ChatID string `json:"chatId"`
		Type   string `json:"type"`
	} `json:"chat"`
	From struct {
		UserID    string `json:"userId"`
		FirstName string `json:"firstName"`
	} `json:"from"`
	Parts []struct {
		Type    string        `json:"type"`
		Payload vkFilePayload `json:"payload"`
	} `json:"parts"`
}

type vkFilePayload struct {
	FileID   string `json:"fileId"`
	FileName string `json:"fileName"`
	FileSize int64  `json:"fileSize"`
	URL      string `json:"url"`
	Caption  string `json:"caption"`
}

func (a *vkTeamsAdapter) deliver(ctx context.Context, client *messenger.Client, message vkMessagePayload) error {
	peer := messenger.Peer{ChatID: message.Chat.ChatID, UserID: message.From.UserID, TargetID: message.Chat.ChatID, Display: message.From.FirstName, IsGroup: message.Chat.Type != "private"}
	if strings.TrimSpace(message.Text) == "/stop" {
		return client.StopMessage(ctx, peer, message.MsgID)
	}
	delivery := messenger.Delivery{Peer: peer, Async: true, Message: messenger.IncomingMessage{Key: message.MsgID, Text: message.Text}}
	for _, part := range message.Parts {
		switch part.Type {
		case "image", "file", "voice", "video":
			attachment, err := a.download(ctx, client, part.Payload, part.Type)
			if errors.Is(err, wire.ErrUnavailable) {
				delivery.Message.Text += "\n[Attachment unavailable]"
				continue
			}
			if err != nil {
				for _, previous := range delivery.Message.Attachments {
					client.ReleaseBlob(ctx, previous.Handle)
				}
				return fmt.Errorf("download VK attachment: %w", err)
			}
			delivery.Message.Attachments = append(delivery.Message.Attachments, attachment)
		case "reply", "forward":
			delivery.Message.ReplyTo = &messenger.MessageRef{Key: part.Payload.FileID, Text: part.Payload.Caption}
		}
	}
	_, err := client.Deliver(ctx, delivery)
	return err
}

func (a *vkTeamsAdapter) download(ctx context.Context, client *messenger.Client, file vkFilePayload, kind string) (messenger.Attachment, error) {
	address := file.URL
	if address == "" {
		address = a.base(client) + "/files/download?fileId=" + url.QueryEscape(file.FileID) + "&token=${VK_TEAMS_TOKEN}"
	}
	if file.URL != "" && !wire.TrustedMediaURL(address, "api.myteam.mail.ru,"+client.Setting("trusted_media_hosts")) {
		return messenger.Attachment{}, wire.ErrUnavailable
	}
	response, err := client.Fetch(ctx, messenger.FetchRequest{URL: address, ResponseBody: "handle", TimeoutMS: 120000})
	if err != nil {
		return messenger.Attachment{}, err
	}
	if response.Status != 200 {
		client.ReleaseBlob(ctx, response.Handle)
		return messenger.Attachment{}, wire.DownloadError(response.Status)
	}
	name := file.FileName
	if name == "" {
		name = "file.bin"
	}
	mime := ""
	if values := response.Headers["Content-Type"]; len(values) > 0 {
		mime = strings.Split(values[0], ";")[0]
	}
	return messenger.Attachment{Kind: kind, Name: name, MIME: mime, Handle: response.Handle, Size: response.Size}, nil
}

func vkTarget(peer messenger.Peer, conversation string) string {
	if peer.TargetID != "" {
		return peer.TargetID
	}
	if peer.IsGroup {
		return peer.ChatID
	}
	if peer.UserID != "" {
		return peer.UserID
	}
	return strings.TrimPrefix(strings.TrimPrefix(conversation, "chat:"), "user:")
}

func (a *vkTeamsAdapter) Send(ctx context.Context, client *messenger.Client, request messenger.SendRequest) (messenger.SendResponse, error) {
	params := url.Values{"chatId": {vkTarget(request.Peer, request.Conversation)}, "text": {request.Text}, "request-id": {request.Key}}
	if request.ReplyTo != "" {
		params.Set("replyMsgId", request.ReplyTo)
	}
	var response struct {
		OK    *bool  `json:"ok"`
		MsgID string `json:"msgId"`
	}
	address := a.base(client) + "/messages/sendText?" + params.Encode() + "&token=${VK_TEAMS_TOKEN}"
	err := client.JSON(ctx, "POST", address, nil, nil, &response)
	if err != nil {
		return messenger.SendResponse{}, err
	}
	if (response.OK != nil && !*response.OK) || response.MsgID == "" || response.MsgID == "0" {
		return messenger.SendResponse{}, errors.New("VK Teams send failed or returned no message ID")
	}
	return messenger.SendResponse{MessageKey: response.MsgID}, nil
}

func (a *vkTeamsAdapter) SendFile(ctx context.Context, client *messenger.Client, request messenger.FileRequest) (messenger.SendResponse, error) {
	params := url.Values{"chatId": {vkTarget(request.Peer, request.Conversation)}, "caption": {request.Caption}}
	if request.ReplyTo != "" {
		params.Set("replyMsgId", request.ReplyTo)
	}
	parts := []messenger.FetchPart{{Name: "file", Handle: request.Handle, Filename: request.Name, MIME: request.MIME}}
	response, err := client.Fetch(ctx, messenger.FetchRequest{
		URL: a.base(client) + "/messages/sendFile?" + params.Encode() + "&token=${VK_TEAMS_TOKEN}", Method: "POST", Multipart: parts, TimeoutMS: 120000,
	})
	if err != nil {
		return messenger.SendResponse{}, err
	}
	var result struct {
		OK    *bool  `json:"ok"`
		MsgID string `json:"msgId"`
	}
	if response.Base64 != "" {
		data, err := base64.StdEncoding.DecodeString(response.Base64)
		if err != nil {
			return messenger.SendResponse{}, err
		}
		if err := json.Unmarshal(data, &result); err != nil {
			return messenger.SendResponse{}, err
		}
	}
	if response.Status < 200 || response.Status >= 300 {
		return messenger.SendResponse{}, fmt.Errorf("sendFile returned HTTP %d", response.Status)
	}
	if (result.OK != nil && !*result.OK) || result.MsgID == "" || result.MsgID == "0" {
		return messenger.SendResponse{}, errors.New("VK Teams sendFile failed or returned no message ID")
	}
	return messenger.SendResponse{MessageKey: result.MsgID}, nil
}

func (a *vkTeamsAdapter) Typing(ctx context.Context, client *messenger.Client, conversation string, active bool) error {
	if !active {
		return nil
	}
	params := url.Values{"chatId": {strings.TrimPrefix(strings.TrimPrefix(conversation, "chat:"), "user:")}, "actions": {"typing"}}
	return client.JSON(ctx, "GET", a.base(client)+"/chats/sendActions?"+params.Encode()+"&token=${VK_TEAMS_TOKEN}", nil, nil, nil)
}
