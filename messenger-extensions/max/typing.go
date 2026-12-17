package main

import (
	"context"
	"strconv"
	"strings"

	"github.com/EvilFreelancer/coddy-agent/sdk/messenger"
	"github.com/coddy-project/coddy-extentions/messenger-extensions/internal/wire"
)

// The polling instance knows the MAX dialog id, but each channel.typing call
// runs in a fresh instance with only the host conversation key (user:<id>).
const dialogKey = "max-dialogs"

type dialog struct {
	User string `json:"user"`
	Chat int64  `json:"chat"`
}

func rememberDialog(ctx context.Context, client *messenger.Client, user string, chat int64) error {
	var dialogs []dialog
	if err := client.KVGet(ctx, dialogKey, &dialogs); err != nil {
		return err
	}
	for i, entry := range dialogs {
		if entry.User == user {
			if entry.Chat == chat {
				return nil
			}
			dialogs = append(dialogs[:i], dialogs[i+1:]...)
			break
		}
	}
	// Keep one bounded value below the host's 64 KiB per-key limit.
	dialogs = append(dialogs, dialog{User: user, Chat: chat})
	if len(dialogs) > 512 {
		dialogs = dialogs[len(dialogs)-512:]
	}
	return client.KVPut(ctx, dialogKey, dialogs)
}

func (a *maxAdapter) Typing(ctx context.Context, client *messenger.Client, conversation string, active bool) error {
	// MAX expires typing_on automatically after the host stops refreshing it.
	if !active {
		return nil
	}
	kind, id, _ := strings.Cut(conversation, ":")
	var chatID int64
	switch kind {
	case "chat":
		var err error
		chatID, err = strconv.ParseInt(id, 10, 64)
		if err != nil {
			return err
		}
	case "user":
		var dialogs []dialog
		if err := client.KVGet(ctx, dialogKey, &dialogs); err != nil {
			return err
		}
		for _, entry := range dialogs {
			if entry.User == id {
				chatID = entry.Chat
				break
			}
		}
	}
	if chatID == 0 {
		return nil
	}
	a.init(client)
	return wire.JSON(ctx, client, "POST", a.base+"/chats/"+strconv.FormatInt(chatID, 10)+"/actions", maxAuth(), map[string]string{"action": "typing_on"}, nil)
}
