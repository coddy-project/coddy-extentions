package main

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/EvilFreelancer/coddy-agent/sdk/messenger"
	"github.com/coddy-project/coddy-extentions/messenger-extensions/testutil"
)

func TestMAXHistoryRequiresGroupClickAndChecksReader(t *testing.T) {
	var queries []string
	host := &testutil.Host{Command: func(req messenger.CommandRequest) messenger.CommandResult {
		queries = append(queries, req.Message.Name+" "+req.Message.Arguments)
		if req.Message.Name == "resume" {
			return messenger.CommandResult{Kind: "answer", SessionID: "sess_a", Text: "Выбрана сессия Winter"}
		}
		if req.Peer.UserID != "42" {
			return messenger.CommandResult{Kind: "answer", Text: "Нет доступа"}
		}
		h := &messenger.HistoryPage{Title: "Winter", Total: 20, HasMore: true}
		if req.Message.Arguments == "sess_a" {
			h.Lines = []messenger.HistoryLine{{Role: "assistant", Text: "private preview"}}
		} else {
			if req.Peer.ChatID != "7" || !req.Peer.IsGroup {
				t.Fatalf("lost group: %+v", req.Peer)
			}
			h.Text = "older messages"
			h.Pages = 2
		}
		return messenger.CommandResult{Kind: "answer", SessionID: "sess_a", History: h}
	}}
	client := testutil.Client(host, nil)
	a := &maxAdapter{}
	a.init(client)
	for _, kind := range []string{"dialog", "chat"} {
		if err := a.command(t.Context(), client, a.peer(maxUser{UserID: 42}, 7, kind), "msg", "resume", "sess_a"); err != nil {
			t.Fatal(err)
		}
		body := host.LastFetch(t).JSONBody
		if strings.Contains(body, "Winter") != (kind == "dialog") || !strings.Contains(body, "history:sess_a:0") || strings.Contains(body, "private preview") != (kind == "dialog") {
			t.Fatalf("%s: %s", kind, body)
		}
	}
	if strings.Join(queries, ",") != "resume sess_a,history sess_a,resume sess_a" {
		t.Fatalf("unexpected reads %v", queries)
	}
	click := func(user string) {
		t.Helper()
		update := maxUpdate{UpdateType: "message_callback", Message: json.RawMessage(`{"recipient":{"chat_id":7,"chat_type":"chat"},"body":{"mid":"card"}}`), Callback: json.RawMessage(`{"callback_id":"cb","user":{"user_id":` + user + `},"payload":"history:sess_a:0"}`)}
		if err := a.handleUpdate(t.Context(), client, update); err != nil {
			t.Fatal(err)
		}
	}
	click("99")
	if fetches := maxFetches(t, host); len(fetches) != 3 || !strings.Contains(fetches[2].URL, "/answers?") {
		t.Fatal("a different reader changed a shared card")
	}
	click("42")
	fetches := maxFetches(t, host)
	if len(fetches) != 5 || fetches[3].Method != "PUT" || !strings.Contains(fetches[3].URL, "message_id=card") || !strings.Contains(fetches[3].JSONBody, "older messages") || !strings.Contains(fetches[3].JSONBody, "history:sess_a:1") || queries[4] != "history sess_a 0" {
		t.Fatalf("page %v %+v", queries, fetches)
	}
}
