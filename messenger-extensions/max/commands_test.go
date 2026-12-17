package main

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	"github.com/EvilFreelancer/coddy-agent/sdk/messenger"
	"github.com/coddy-project/coddy-extentions/messenger-extensions/testutil"
)

func TestMAXDenialIsSilentBeforeAnyWork(t *testing.T) {
	host := &testutil.Host{Admitted: func(peer messenger.Peer) bool { return false }}
	client := testutil.Client(host, nil)
	a := &maxAdapter{}
	a.init(client)
	for _, update := range []maxUpdate{
		{UpdateType: "bot_started", ChatID: 17, User: &maxUser{UserID: 42}},
		{UpdateType: "message_created", Message: json.RawMessage(`{"sender":{"user_id":42},"recipient":{"chat_id":7,"chat_type":"chat"},"body":{"mid":"m","text":"/help"}}`)},
		{UpdateType: "message_created", Message: json.RawMessage(`{"sender":{"user_id":42},"recipient":{"chat_id":17,"chat_type":"dialog"},"body":{"mid":"f","attachments":[{"type":"image","payload":{"url":"https://max.example/photo"}}]}}`)},
	} {
		host.Calls = nil
		if err := a.handleUpdate(t.Context(), client, update); err != nil {
			t.Fatal(err)
		}
		if len(host.Calls) != 1 || host.Calls[0].Operation != "channel.admitted" {
			t.Fatalf("denied %s: %+v", update.UpdateType, host.Calls)
		}
	}
}

func TestMAXStartAndHelpAreHostCommands(t *testing.T) {
	var names []string
	host := &testutil.Host{Command: func(req messenger.CommandRequest) messenger.CommandResult {
		if req.Peer.UserID != "42" || req.Peer.IsGroup || req.Message.Key == "" {
			t.Fatalf("command %+v", req)
		}
		names = append(names, req.Message.Name)
		return messenger.CommandResult{Kind: "answer", Text: "Справка"}
	}}
	client := testutil.Client(host, nil)
	a := &maxAdapter{}
	a.init(client)
	for _, update := range []maxUpdate{
		{UpdateType: "bot_started", ChatID: 17, User: &maxUser{UserID: 42}, Timestamp: 55},
		{UpdateType: "message_created", Message: json.RawMessage(`{"sender":{"user_id":42},"recipient":{"chat_id":17,"chat_type":"dialog"},"body":{"mid":"m","text":"/help"}}`)},
		{UpdateType: "message_created", Message: json.RawMessage(`{"sender":{"user_id":42},"recipient":{"chat_id":17,"chat_type":"dialog"},"body":{"mid":"s","text":"/start"}}`)},
	} {
		if err := a.handleUpdate(t.Context(), client, update); err != nil {
			t.Fatal(err)
		}
	}
	if strings.Join(names, ",") != "start,help,start" {
		t.Fatalf("commands %v", names)
	}
	for _, call := range host.Calls {
		if call.Operation == "channel.deliver" {
			t.Fatal("unexpected turn")
		}
	}
	if len(maxFetches(t, host)) != 3 {
		t.Fatal("missing host replies")
	}
	for _, req := range maxFetches(t, host) {
		if !strings.Contains(req.URL, "user_id=42") || !strings.Contains(req.JSONBody, "Справка") {
			t.Fatalf("wrong reply %+v", req)
		}
	}
}

func TestMAXTypingUsesDialogIDAcrossInstances(t *testing.T) {
	host := &testutil.Host{}
	client := testutil.Client(host, nil)
	update := maxUpdate{UpdateType: "message_created", Message: json.RawMessage(`{"sender":{"user_id":42},"recipient":{"chat_id":987,"chat_type":"dialog"},"body":{"mid":"m","text":"hello"}}`)}
	if err := (&maxAdapter{}).handleUpdate(t.Context(), client, update); err != nil {
		t.Fatal(err)
	}
	for _, conversation := range []string{"user:42", "user:42", "user:404", "chat:-7"} {
		for _, active := range []bool{true, false} {
			if err := (&maxAdapter{}).Typing(t.Context(), client, conversation, active); err != nil {
				t.Fatal(err)
			}
		}
	}
	fetches := maxFetches(t, host)
	if len(fetches) != 3 {
		t.Fatalf("typing calls %+v", fetches)
	}
	for i, want := range []string{"987", "987", "-7"} {
		if !strings.HasSuffix(fetches[i].URL, "/chats/"+want+"/actions") || !strings.Contains(fetches[i].JSONBody, "typing_on") {
			t.Errorf("typing %d: %+v", i, fetches[i])
		}
	}
}

func TestMAXPagedResumeRechecksAccess(t *testing.T) {
	var queries []string
	host := &testutil.Host{Command: func(req messenger.CommandRequest) messenger.CommandResult {
		queries = append(queries, req.Message.Arguments)
		if req.Message.Name != "resume" || req.Peer.ChatID != "7" || !req.Peer.IsGroup {
			t.Fatalf("bad command %+v", req)
		}
		if req.Message.Arguments != "" {
			return messenger.CommandResult{Kind: "answer", Text: "Продолжаем"}
		}
		result := messenger.CommandResult{Name: "resume", Kind: "options", Text: "Выберите сессию"}
		for i := range 96 {
			result.Options = append(result.Options, messenger.CommandOption{ID: fmt.Sprintf("sess_%d", i), Label: fmt.Sprintf("[web] Title %d", i)})
		}
		return result
	}}
	client := testutil.Client(host, nil)
	a := &maxAdapter{}
	a.init(client)
	if err := a.command(t.Context(), client, a.peer(maxUser{UserID: 42}, 7, "chat"), "m", "resume", ""); err != nil {
		t.Fatal(err)
	}
	first := host.LastFetch(t)
	if !strings.Contains(first.JSONBody, "page:resume:1") || strings.Contains(first.JSONBody, "sess_95") {
		t.Fatalf("first page %.350s", first.JSONBody)
	}
	click := func(payload string) {
		t.Helper()
		update := maxUpdate{UpdateType: "message_callback", Message: json.RawMessage(`{"recipient":{"chat_id":7,"chat_type":"chat"},"body":{"mid":"menu"}}`), Callback: json.RawMessage(`{"callback_id":"cb","user":{"user_id":42},"payload":"` + payload + `"}`)}
		if err := a.handleUpdate(t.Context(), client, update); err != nil {
			t.Fatal(err)
		}
	}
	click("page:resume:1")
	fetches := maxFetches(t, host)
	if len(fetches) != 3 || fetches[1].Method != "PUT" || !strings.Contains(fetches[1].URL, "message_id=menu") || strings.Contains(fetches[1].JSONBody, "Title") || !strings.Contains(fetches[1].JSONBody, "command:resume:sess_10") {
		t.Fatalf("second page %.500v", fetches)
	}
	click("command:resume:sess_10")
	host.Admitted = func(messenger.Peer) bool { return false }
	before := len(maxFetches(t, host))
	click("page:resume:2")
	click("command:resume:sess_20")
	fetches = maxFetches(t, host)
	if strings.Join(queries, ",") != ",,sess_10" || len(fetches) != before+2 {
		t.Fatalf("denied callback ran: %v, %d", queries, len(fetches))
	}
	for _, f := range fetches[before:] {
		if !strings.Contains(f.URL, "/answers?") {
			t.Fatal("denied callback sent a message")
		}
	}
}

func TestMAXMissingAdmissionOperationKeepsUpdate(t *testing.T) {
	host := &maxFailingHost{fail: func(request messenger.HostRequest) error {
		if request.Operation == "channel.admitted" {
			return &messenger.Failure{Code: "permission_denied"}
		}
		return nil
	}}
	client := messenger.NewClient(host, messenger.Channel{Name: "max-messenger/main"})
	raw := json.RawMessage(`{"update_type":"message_created","message":{"sender":{"user_id":42},"body":{"mid":"m","text":"hello"}}}`)
	if err := queueUpdate(t.Context(), client, raw); err != nil {
		t.Fatal(err)
	}
	if err := (&maxAdapter{}).replayUpdates(t.Context(), client); err == nil {
		t.Fatal("missing admission operation silently discarded a message")
	}
	pending, err := pendingUpdates(t.Context(), client)
	if err != nil || len(pending) != 1 {
		t.Fatalf("pending %s, %v", pending, err)
	}
}

func TestMAXFilteredMenuDoesNotReplaySearch(t *testing.T) {
	result := messenger.CommandResult{Name: "resume", Kind: "options", Text: "Выберите"}
	for i := range 11 {
		result.Options = append(result.Options, messenger.CommandOption{ID: fmt.Sprint(i), Label: "Topic"})
	}
	raw, err := json.Marshal(commandMenu(result, 0, true))
	if err != nil || strings.Contains(string(raw), "page:") || !strings.Contains(string(raw), "10 из 11") {
		t.Fatalf("menu %s, %v", raw, err)
	}
}

func TestMAXPageRequiresOriginalRecipient(t *testing.T) {
	host := &testutil.Host{Command: func(req messenger.CommandRequest) messenger.CommandResult {
		t.Fatalf("ambiguous menu queried private sessions: %+v", req)
		return messenger.CommandResult{}
	}}
	client := testutil.Client(host, nil)
	a := &maxAdapter{}
	a.init(client)
	for _, original := range []string{
		`null`,
		`{"body":{"mid":"menu"}}`,
		`{"recipient":{"chat_type":"dialog","chat_id":17},"body":{"mid":"other"}}`,
	} {
		update := maxUpdate{UpdateType: "message_callback", MessageID: "menu", Message: json.RawMessage(original), Callback: json.RawMessage(`{"callback_id":"cb","user":{"user_id":42},"payload":"page:resume:1"}`)}
		if err := a.handleUpdate(t.Context(), client, update); err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(host.LastFetch(t).URL, "/answers?") {
			t.Fatal("missing callback acknowledgement")
		}
	}
}

func TestMAXResumeRequestsOnlyTheVisiblePage(t *testing.T) {
	var pages []int
	host := &testutil.Host{Command: func(req messenger.CommandRequest) messenger.CommandResult {
		m := req.Message
		if m.PageSize != 10 || m.Arguments != "" {
			t.Fatalf("request %+v", m)
		}
		pages = append(pages, m.Page)
		return messenger.CommandResult{Kind: "options", Name: "resume", Page: m.Page, Pages: 11, Total: 101, Options: []messenger.CommandOption{{ID: fmt.Sprintf("sess_%d", m.Page*10), Label: "Session"}}}
	}}
	client := testutil.Client(host, nil)
	a := &maxAdapter{}
	a.init(client)
	peer := a.peer(maxUser{UserID: 42}, 7, "dialog")
	if err := a.command(t.Context(), client, peer, "start", "resume", ""); err != nil {
		t.Fatal(err)
	}
	if body := host.LastFetch(t).JSONBody; !strings.Contains(body, "page:resume:1") {
		t.Fatal(body)
	}
	if err := a.changePage(t.Context(), client, peer, "menu", "cb", "resume", "10"); err != nil {
		t.Fatal(err)
	}
	body := host.LastFetch(t).JSONBody
	if fmt.Sprint(pages) != "[0 10]" || !strings.Contains(body, "command:resume:sess_100") || !strings.Contains(body, "11/11") || !strings.Contains(body, "page:resume:9") || strings.Contains(body, "page:resume:11") {
		t.Fatal(pages, body)
	}
}

func TestMAXFilteredRemoteMenuUsesTotal(t *testing.T) {
	r := messenger.CommandResult{Name: "resume", Pages: 16, Total: 151, Options: make([]messenger.CommandOption, 10)}
	body, err := json.Marshal(commandMenu(r, 0, true))
	if err != nil || !strings.Contains(string(body), "10 из 151") || strings.Contains(string(body), "page:resume:") {
		t.Fatal(string(body), err)
	}
}
