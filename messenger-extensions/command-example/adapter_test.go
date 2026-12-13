package main

import (
	"context"
	"testing"

	"github.com/EvilFreelancer/coddy-agent/sdk/messenger"
)

func TestCommandExampleUsesMessageAndPrompt(t *testing.T) {
	adapter := &commandExampleAdapter{}
	result, err := adapter.Command(context.Background(), nil, messenger.CommandRequest{Message: messenger.CommandMessage{Name: "command-example-echo", Arguments: "hello"}})
	if err != nil || result.Message != "command-example: hello" || result.Prompt != "" {
		t.Fatalf("result %+v, err %v", result, err)
	}
	result, err = adapter.Command(context.Background(), nil, messenger.CommandRequest{Message: messenger.CommandMessage{Name: "command-example-prompt", Arguments: "hello"}})
	if err != nil || result.Prompt == "" {
		t.Fatalf("result %+v, err %v", result, err)
	}
}
