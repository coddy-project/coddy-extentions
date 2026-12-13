package main

import (
	"context"
	"strings"

	"github.com/EvilFreelancer/coddy-agent/sdk/messenger"
)

type commandExampleAdapter struct{}

func (a *commandExampleAdapter) Serve(ctx context.Context, client *messenger.Client) error {
	for {
		cancelled, err := client.Sleep(ctx, 30000)
		if err != nil || cancelled {
			return err
		}
	}
}

func (a *commandExampleAdapter) Send(_ context.Context, _ *messenger.Client, _ messenger.SendRequest) (messenger.SendResponse, error) {
	return messenger.SendResponse{}, nil
}

func (a *commandExampleAdapter) Command(_ context.Context, _ *messenger.Client, request messenger.CommandRequest) (messenger.CommandResult, error) {
	if request.Message.Name == "command-example-prompt" {
		return messenger.CommandResult{Prompt: "Summarize the extension command example: " + request.Message.Arguments}, nil
	}
	return messenger.CommandResult{Message: "command-example: " + strings.TrimSpace(request.Message.Arguments)}, nil
}
