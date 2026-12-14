package main

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"strconv"
	"strings"
	"testing"

	"github.com/EvilFreelancer/coddy-agent/sdk/messenger"
	"github.com/coddy-project/coddy-extentions/messenger-extensions/testutil"
)

func TestMAXSendMeasuresTheRenderedForm(t *testing.T) {
	host := &testutil.Host{Fetch: func(request messenger.FetchRequest) messenger.FetchResponse {
		return messenger.FetchResponse{Status: 200, Base64: base64.StdEncoding.EncodeToString([]byte(`{"message":{"body":{"mid":"mid-1"}}}`))}
	}}
	client := testutil.Client(host, map[string]string{"base_url": "https://max.example"})
	adapter := &maxAdapter{}
	response, err := adapter.Send(context.Background(), client, messenger.SendRequest{
		Peer: messenger.Peer{UserID: "42", TargetID: "user:42"}, Text: "README.md https://example.com", Format: "markdown",
	})
	if err != nil || response.MessageKey != "mid-1" {
		t.Fatalf("response %+v, err %v", response, err)
	}
	request := host.LastFetch(t)
	var body map[string]any
	if err := json.Unmarshal([]byte(request.JSONBody), &body); err != nil {
		t.Fatal(err)
	}
	text := body["text"].(string)
	if !strings.Contains(text, "README.\u200bmd") || !strings.Contains(text, "https://example.com") || request.Headers["Authorization"] != "${MAX_BOT_TOKEN}" {
		t.Fatalf("body %+v, headers %+v", body, request.Headers)
	}
	units, err := adapter.Measure(context.Background(), client, messenger.SendRequest{Text: "README.md 😀"})
	if err != nil || units != 13 {
		t.Fatalf("units %d, err %v", units, err)
	}
}

func TestMAXIncomingMessageIncludesQuotedFiles(t *testing.T) {
	host := &testutil.Host{Fetch: func(request messenger.FetchRequest) messenger.FetchResponse {
		return messenger.FetchResponse{Status: 200, Base64: "", Headers: map[string][]string{"Content-Type": {"image/webp"}}, Handle: "blob-1", Size: 123}
	}}
	client := testutil.Client(host, map[string]string{"base_url": "https://max.example", "admin_ids": "42"})
	adapter := &maxAdapter{}
	adapter.init(client)
	update := maxUpdate{UpdateType: "message_created", Message: json.RawMessage(`{
		"sender":{"user_id":42,"first_name":"Vladimir"},
		"recipient":{"chat_id":7,"chat_type":"chat"},
		"body":{"mid":"mid-1","text":"look"},
		"link":{"type":"reply","message":{"mid":"mid-0","text":"photo","attachments":[{"type":"image","payload":{"photo_id":9,"url":"https://max.example/photo"}}]}}
	}`)}
	if err := adapter.handleUpdate(context.Background(), client, update); err != nil {
		t.Fatal(err)
	}
	var delivered messenger.Delivery
	for _, call := range host.Calls {
		if call.Operation == "channel.deliver" {
			if err := json.Unmarshal(call.Data, &delivered); err != nil {
				t.Fatal(err)
			}
		}
	}
	if delivered.Message.Key != "mid-1" || !delivered.Peer.IsGroup || !delivered.Peer.IsAdmin || delivered.Message.ReplyTo == nil || len(delivered.Message.ReplyTo.Attachments) != 1 {
		t.Fatalf("delivery %+v", delivered)
	}
	attachment := delivered.Message.ReplyTo.Attachments[0]
	if attachment.Kind != "image" || attachment.Handle != "blob-1" || attachment.MIME != "image/webp" {
		t.Fatalf("attachment %+v", attachment)
	}
}

func TestMAXChannelAdminsDrivePeerIdentity(t *testing.T) {
	host := &testutil.Host{Admins: []string{"42"}}
	client := testutil.Client(host, map[string]string{"base_url": "https://max.example", "admin_ids": "7"})
	adapter := &maxAdapter{}
	adapter.init(client)
	if err := adapter.refreshAdmins(context.Background(), client); err != nil {
		t.Fatal(err)
	}
	if peer := adapter.peer(maxUser{UserID: 42}, 0, "dialog"); !peer.IsAdmin {
		t.Fatalf("host administrator was not recognized: %+v", peer)
	}
	if peer := adapter.peer(maxUser{UserID: 7}, 0, "dialog"); peer.IsAdmin {
		t.Fatalf("manifest administrator overrode the host policy: %+v", peer)
	}
	host.Admins = []string{"7"}
	if err := adapter.refreshAdmins(context.Background(), client); err != nil {
		t.Fatal(err)
	}
	if peer := adapter.peer(maxUser{UserID: 7}, 0, "dialog"); !peer.IsAdmin {
		t.Fatalf("reloaded administrator was not recognized: %+v", peer)
	}
}

func TestMAXFileRetrySendsOnlyTheMessage(t *testing.T) {
	calls := 0
	var urls []string
	host := &testutil.Host{Fetch: func(request messenger.FetchRequest) messenger.FetchResponse {
		calls++
		urls = append(urls, request.URL)
		switch calls {
		case 1:
			return messenger.FetchResponse{Status: 200, Base64: base64.StdEncoding.EncodeToString([]byte(`{"url":"https://upload.example"}`))}
		case 2:
			return messenger.FetchResponse{Status: 200, Base64: base64.StdEncoding.EncodeToString([]byte(`{"token":"token-1"}`))}
		case 3:
			return messenger.FetchResponse{Status: 400, Base64: base64.StdEncoding.EncodeToString([]byte(`{"code":"attachment.not.ready"}`))}
		default:
			return messenger.FetchResponse{Status: 200, Base64: base64.StdEncoding.EncodeToString([]byte(`{"message":{"body":{"mid":"mid-1"}}}`))}
		}
	}}
	client := testutil.Client(host, map[string]string{"base_url": "https://max.example"})
	adapter := &maxAdapter{}
	request := messenger.FileRequest{Peer: messenger.Peer{UserID: "42", TargetID: "user:42"}, Key: "turn-1:file:1", Handle: "blob-1", Name: "report.txt", Caption: "report"}
	if _, err := adapter.SendFile(context.Background(), client, request); err == nil {
		t.Fatal("the first message unexpectedly succeeded")
	}
	response, err := adapter.SendFile(context.Background(), client, request)
	if err != nil || response.MessageKey != "mid-1" {
		t.Fatalf("response %+v, err %v", response, err)
	}
	if len(urls) != 4 || urls[2] != urls[3] || !strings.Contains(urls[3], "/messages?") {
		t.Fatalf("retry requests %v", urls)
	}
}

func TestMAXCardAnswerKeepsItsIdentity(t *testing.T) {
	host := &testutil.Host{}
	client := testutil.Client(host, map[string]string{"base_url": "https://max.example"})
	adapter := &maxAdapter{}
	if err := adapter.Ask(context.Background(), client, messenger.AskRequest{
		Conversation: "chat:7", AskID: "ask-1", Text: "Allow?", Options: []messenger.AskOption{{ID: "allow", Label: "Allow"}}, Custom: true,
	}); err != nil {
		t.Fatal(err)
	}
	request := host.LastFetch(t)
	if !strings.Contains(request.JSONBody, "ask:ask-1:allow") || !strings.Contains(request.JSONBody, "ask:ask-1:custom") {
		t.Fatalf("card %s", request.JSONBody)
	}
	update := maxUpdate{UpdateType: "message_callback", Message: json.RawMessage(`{"recipient":{"chat_id":7,"chat_type":"chat"}}`), Callback: json.RawMessage(`{"callback_id":"cb-1","payload":"ask:ask-1:allow","user":{"user_id":42}}`)}
	if err := adapter.handleCallback(context.Background(), client, update); err != nil {
		t.Fatal(err)
	}
	found := false
	for _, call := range host.Calls {
		if call.Operation == "channel.answer" {
			found = true
			var answer messenger.AskAnswer
			if err := json.Unmarshal(call.Data, &answer); err != nil {
				t.Fatal(err)
			}
			if answer.AskID != "ask-1" || answer.Choice != "allow" || answer.Peer.ChatID != "7" || answer.Peer.UserID != "42" {
				t.Fatalf("answer %+v", answer)
			}
		}
	}
	if !found {
		t.Fatal("callback was not delivered to the waiting card")
	}
}

func TestMAXStepCreatesThenEditsOneCard(t *testing.T) {
	host := &testutil.Host{Fetch: func(request messenger.FetchRequest) messenger.FetchResponse {
		return messenger.FetchResponse{Status: 200, Base64: base64.StdEncoding.EncodeToString([]byte(`{"message":{"body":{"mid":"mid-1"}}}`))}
	}}
	client := testutil.Client(host, map[string]string{"base_url": "https://max.example"})
	adapter := &maxAdapter{}
	request := messenger.StepRequest{Conversation: "user:42", Peer: messenger.Peer{UserID: "42", TargetID: "user:42"}, TurnID: "turn-1"}
	request.Step = messenger.Step{ToolCallID: "call-1", Name: "run_command", Title: "run_command", Status: "pending", Seq: 1}
	response, err := adapter.Step(context.Background(), client, request)
	if err != nil || response.MessageKey != "mid-1" {
		t.Fatalf("response %+v, err %v", response, err)
	}
	request.MessageKey = response.MessageKey
	request.Step.Status = "completed"
	request.Step.Text = "ok"
	request.Step.Seq = 2
	if _, err := adapter.Step(context.Background(), client, request); err != nil {
		t.Fatal(err)
	}
	fetches := maxFetches(t, host)
	if len(fetches) != 2 {
		t.Fatalf("%d fetches, want create and edit", len(fetches))
	}
	first, second := fetches[0], fetches[1]
	if !strings.Contains(first.JSONBody, "inline_keyboard") || !strings.Contains(first.JSONBody, "step:call-1:0") {
		t.Fatalf("card %s", first.JSONBody)
	}
	if !strings.Contains(second.URL, "message_id=mid-1") || !strings.Contains(second.JSONBody, "✅ Готово") {
		t.Fatalf("edit %+v", second)
	}
}

func TestMAXStepDetailsPagesAndCardRestore(t *testing.T) {
	host := &testutil.Host{}
	client := testutil.Client(host, map[string]string{"base_url": "https://max.example"})
	adapter := &maxAdapter{}
	step := messenger.Step{ToolCallID: "call-1", Title: "df -h", Status: "completed", Text: strings.Repeat("x", maxStepPageText+10), Seq: 1}
	if err := client.KVPut(context.Background(), "max-step:call-1", step); err != nil {
		t.Fatal(err)
	}
	update := maxUpdate{MessageID: "mid-1"}
	if err := adapter.showStepDetails(context.Background(), client, update, "cb-1", "call-1", "1"); err != nil {
		t.Fatal(err)
	}
	fetches := maxFetches(t, host)
	request := fetches[0]
	if !strings.Contains(request.JSONBody, "Страница 2/2") || !strings.Contains(request.JSONBody, "step:call-1:card") {
		t.Fatalf("details %s", request.JSONBody)
	}
	if err := adapter.showStepDetails(context.Background(), client, update, "", "call-1", "card"); err != nil {
		t.Fatal(err)
	}
	fetches = maxFetches(t, host)
	if !strings.Contains(fetches[len(fetches)-1].JSONBody, "Подробности") {
		t.Fatalf("card keyboard was not restored: %+v", fetches[len(fetches)-1])
	}
}

func TestMAXStepOverflowUsesOneSummary(t *testing.T) {
	host := &testutil.Host{Fetch: func(request messenger.FetchRequest) messenger.FetchResponse {
		return messenger.FetchResponse{Status: 200, Base64: base64.StdEncoding.EncodeToString([]byte(`{"message":{"body":{"mid":"mid-overflow"}}}`))}
	}}
	client := testutil.Client(host, map[string]string{"base_url": "https://max.example"})
	adapter := &maxAdapter{}
	for index := 1; index <= maxStepsPerTurn+2; index++ {
		id := "call-" + strconv.Itoa(index)
		request := messenger.StepRequest{Conversation: "user:42", Peer: messenger.Peer{UserID: "42"}, TurnID: "turn-1"}
		request.Step = messenger.Step{ToolCallID: id, Title: id, Status: "completed", Seq: 1}
		if _, err := adapter.Step(context.Background(), client, request); err != nil {
			t.Fatal(err)
		}
	}
	last := host.LastFetch(t)
	if !strings.Contains(last.JSONBody, "Ещё 2 шагов") || !strings.Contains(last.URL, "message_id=mid-overflow") {
		t.Fatalf("overflow %+v", last)
	}
}

func TestMAXReasoningUsesAnExplicitMarker(t *testing.T) {
	host := &testutil.Host{}
	client := testutil.Client(host, map[string]string{"base_url": "https://max.example"})
	adapter := &maxAdapter{}
	_, err := adapter.Send(context.Background(), client, messenger.SendRequest{Peer: messenger.Peer{UserID: "42"}, Text: "think", Format: "reasoning"})
	if err != nil {
		t.Fatal(err)
	}
	request := host.LastFetch(t)
	var body map[string]any
	if err := json.Unmarshal([]byte(request.JSONBody), &body); err != nil {
		t.Fatal(err)
	}
	if body["format"] != "markdown" || !strings.HasPrefix(body["text"].(string), "💭 ") {
		t.Fatalf("reasoning body %+v", body)
	}
}

func maxFetches(t *testing.T, host *testutil.Host) []messenger.FetchRequest {
	t.Helper()
	var out []messenger.FetchRequest
	for _, call := range host.Calls {
		if call.Operation != "net.fetch" {
			continue
		}
		var request messenger.FetchRequest
		if err := json.Unmarshal(call.Data, &request); err != nil {
			t.Fatal(err)
		}
		out = append(out, request)
	}
	return out
}

func TestMAXCommandShowsChoicesAndAppliesSelection(t *testing.T) {
	host := &testutil.Host{Command: func(request messenger.CommandRequest) messenger.CommandResult {
		if request.Message.Name == "model" && request.Message.Arguments == "" {
			return messenger.CommandResult{OK: true, Kind: "options", Name: "model", Text: "Choose", Options: []messenger.CommandOption{{ID: "test/model", Label: "test/model"}}}
		}
		return messenger.CommandResult{OK: true, Kind: "answer", Text: "Model switched to " + request.Message.Arguments, SessionID: "sess-1"}
	}}
	client := testutil.Client(host, map[string]string{"base_url": "https://max.example"})
	adapter := &maxAdapter{}
	peer := messenger.Peer{UserID: "42", TargetID: "user:42"}
	if err := adapter.command(context.Background(), client, peer, "mid-1", "model", ""); err != nil {
		t.Fatal(err)
	}
	request := host.LastFetch(t)
	if !strings.Contains(request.JSONBody, "command:model:test/model") {
		t.Fatalf("options %s", request.JSONBody)
	}
	if err := adapter.command(context.Background(), client, peer, "cb-1", "model", "test/model"); err != nil {
		t.Fatal(err)
	}
	request = host.LastFetch(t)
	if !strings.Contains(request.JSONBody, "Model switched to test/model") {
		t.Fatalf("answer %s", request.JSONBody)
	}
}

func TestMAXCommandParser(t *testing.T) {
	for _, test := range []struct {
		text      string
		name      string
		arguments string
	}{
		{text: " /resume project graph ", name: "resume", arguments: "project graph"},
		{text: "\ufeff/goal now", name: "goal", arguments: "now"},
		{text: "  \ufeff  /model test/model ", name: "model", arguments: "test/model"},
		{text: "/\ufeffgoal later", name: "goal", arguments: "later"},
	} {
		name, arguments, ok := maxCommand(test.text)
		if !ok || name != test.name || arguments != test.arguments {
			t.Fatalf("maxCommand(%q): name %q, arguments %q, ok %v", test.text, name, arguments, ok)
		}
	}
	if _, _, ok := maxCommand("ordinary text"); ok {
		t.Fatal("ordinary text was treated as a command")
	}
}

func TestMAXBOMStopUsesImmediatePath(t *testing.T) {
	for _, text := range []string{"\ufeff/stop", "/\ufeffstop"} {
		t.Run(strconv.Quote(text), func(t *testing.T) {
			host := &testutil.Host{}
			client := testutil.Client(host, map[string]string{"base_url": "https://max.example"})
			adapter := &maxAdapter{}
			update := maxUpdate{UpdateType: "message_created", Message: json.RawMessage(`{
				"sender":{"user_id":42},"recipient":{"chat_type":"dialog"},
				"body":{"mid":"mid-stop","text":` + strconv.Quote(text) + `}
			}`)}
			if err := adapter.handleUpdate(context.Background(), client, update); err != nil {
				t.Fatal(err)
			}
			if len(host.Calls) != 1 || host.Calls[0].Operation != "channel.stop" {
				t.Fatalf("host calls %+v", host.Calls)
			}
			var delivery messenger.Delivery
			if err := json.Unmarshal(host.Calls[0].Data, &delivery); err != nil {
				t.Fatal(err)
			}
			if delivery.Message.Key != "mid-stop" {
				t.Fatalf("stop delivery %+v", delivery)
			}
		})
	}
}

func TestMAXCardAnswerNamesChoiceAndRetriesAFailedEdit(t *testing.T) {
	edits := 0
	host := &testutil.Host{Fetch: func(request messenger.FetchRequest) messenger.FetchResponse {
		if request.Method == "PUT" {
			edits++
			if edits == 1 {
				return messenger.FetchResponse{Status: 500, Base64: base64.StdEncoding.EncodeToString([]byte(`{"code":"temporary"}`))}
			}
		}
		return messenger.FetchResponse{Status: 200, Base64: base64.StdEncoding.EncodeToString([]byte(`{"message":{"body":{"mid":"mid-card"}}}`))}
	}}
	client := testutil.Client(host, map[string]string{"base_url": "https://max.example"})
	adapter := &maxAdapter{}
	if err := adapter.Ask(context.Background(), client, messenger.AskRequest{Conversation: "chat:7", AskID: "ask-retry", Text: "Allow?", Options: []messenger.AskOption{{ID: "allow", Label: "Allow"}}}); err != nil {
		t.Fatal(err)
	}
	update := maxUpdate{UpdateType: "message_callback", Message: json.RawMessage(`{"recipient":{"chat_id":7,"chat_type":"chat"}}`), Callback: json.RawMessage(`{"callback_id":"cb-1","payload":"ask:ask-retry:allow","user":{"user_id":42}}`)}
	if err := adapter.handleCallback(context.Background(), client, update); err == nil {
		t.Fatal("the failed edit unexpectedly succeeded")
	}
	var mid string
	if err := client.KVGet(context.Background(), maxCardKey("ask-retry"), &mid); err != nil || mid != "mid-card" {
		t.Fatalf("message identity was lost: %q, %v", mid, err)
	}
	if err := adapter.retryCards(context.Background(), client); err != nil {
		t.Fatal(err)
	}
	if err := client.KVGet(context.Background(), maxCardKey("ask-retry"), &mid); err != nil || mid != "" {
		t.Fatalf("card was not settled: %q, %v", mid, err)
	}
	if body := host.LastFetch(t).JSONBody; !strings.Contains(body, "Ответ: Allow") {
		t.Fatalf("settled card %s", body)
	}
	var pending []string
	if err := client.KVGet(context.Background(), maxPendingCardsKey, &pending); err != nil || len(pending) != 0 {
		t.Fatalf("pending cards %v, %v", pending, err)
	}
}

func TestMAXStepPreviewStaysShortAndButtonLabelsFit(t *testing.T) {
	step := messenger.Step{Title: "webfetch", Status: "completed", Text: strings.Repeat("raw page ", 200)}
	if got := maxStepText(step); len([]rune(got)) > 600 || !strings.Contains(got, "…") {
		t.Fatalf("preview length %d", len([]rune(got)))
	}
	if got := clipMAXText(strings.Repeat("x", 200), 128); len([]rune(got)) != 128 {
		t.Fatalf("button label length %d", len([]rune(got)))
	}
}

func TestMAXPlainTextOmitsFormat(t *testing.T) {
	text, format := maxRenderedText("⏹ Прервано.", "plain")
	if text != "⏹ Прервано." || format != "" {
		t.Fatalf("text %q, format %q", text, format)
	}
	if _, format = maxRenderedText("x", "html"); format != "html" {
		t.Fatalf("html became %q", format)
	}
}
