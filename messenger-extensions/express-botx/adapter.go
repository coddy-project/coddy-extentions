package main

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/EvilFreelancer/coddy-agent/sdk/messenger"
	"github.com/coddy-project/coddy-extentions/messenger-extensions/internal/wire"
)

type expressBotxAdapter struct{}

func (a *expressBotxAdapter) Serve(ctx context.Context, client *messenger.Client) error {
	for {
		cancelled, err := client.Sleep(ctx, 30000)
		if err != nil || cancelled {
			return err
		}
	}
}

type botxResult struct {
	Results []struct {
		SyncID string `json:"sync_id"`
	} `json:"results"`
	Errors []json.RawMessage `json:"errors"`
}

func (r botxResult) response() (messenger.SendResponse, error) {
	if len(r.Errors) != 0 || len(r.Results) == 0 || r.Results[0].SyncID == "" {
		return messenger.SendResponse{}, fmt.Errorf("express-botx did not accept the message (%d errors)", len(r.Errors))
	}
	return messenger.SendResponse{MessageKey: r.Results[0].SyncID}, nil
}

func (a *expressBotxAdapter) serviceURL(client *messenger.Client) string {
	return strings.TrimRight(client.Setting("service_url"), "/")
}

func (a *expressBotxAdapter) headers() map[string]string {
	return map[string]string{"Authorization": "Bearer ${EXPRESS_BOTX_API_KEY}"}
}

func (a *expressBotxAdapter) Health(ctx context.Context, client *messenger.Client) error {
	return client.JSON(ctx, "GET", a.serviceURL(client)+"/healthz", a.headers(), nil, nil)
}

func (a *expressBotxAdapter) Send(ctx context.Context, client *messenger.Client, request messenger.SendRequest) (messenger.SendResponse, error) {
	body := map[string]any{"chat_id": expressTarget(request.Peer, request.Conversation), "message": request.Text}
	var response botxResult
	if err := wire.JSON(ctx, client, "POST", a.serviceURL(client)+"/api/v1/send", a.headers(), body, &response); err != nil {
		return messenger.SendResponse{}, err
	}
	return response.response()
}

func (a *expressBotxAdapter) SendFile(ctx context.Context, client *messenger.Client, request messenger.FileRequest) (messenger.SendResponse, error) {
	template, err := wire.Marshal(map[string]any{
		"chat_id": expressTarget(request.Peer, request.Conversation), "message": request.Caption,
		"file": map[string]any{"name": request.Name, "data": wire.Marker("${BLOB_BASE64}")},
	})
	if err != nil {
		return messenger.SendResponse{}, err
	}
	response, err := client.Fetch(ctx, messenger.FetchRequest{
		URL: a.serviceURL(client) + "/api/v1/send", Method: "POST", Headers: a.headers(),
		JSONBlob: &messenger.JSONBlob{Template: string(template), Handle: request.Handle}, TimeoutMS: 120000,
	})
	if err != nil {
		return messenger.SendResponse{}, err
	}
	if response.Status < 200 || response.Status >= 300 {
		return messenger.SendResponse{}, fmt.Errorf("express-botx file send returned HTTP %d", response.Status)
	}
	data, err := base64.StdEncoding.DecodeString(response.Base64)
	if err != nil {
		return messenger.SendResponse{}, err
	}
	var result botxResult
	if err := json.Unmarshal(data, &result); err != nil {
		return messenger.SendResponse{}, err
	}
	return result.response()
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
