package main

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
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
	var failure *messenger.Failure
	if _, err := adapter.SendFile(context.Background(), client, request); !errors.As(err, &failure) || failure.Code != "attachment.not.ready" || !failure.Transient || !failure.Replayable {
		t.Fatalf("expected replayable attachment readiness failure, got %#v", err)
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
	if err := saveMAXStep(context.Background(), client, "mid-1", step); err != nil {
		t.Fatal(err)
	}
	update := maxUpdate{MessageID: "mid-1", Callback: json.RawMessage(`{"callback_id":"cb-1","payload":"step:call-1:1","user":{"user_id":42}}`)}
	if err := adapter.handleCallback(context.Background(), client, update); err != nil {
		t.Fatal(err)
	}
	fetches := maxFetches(t, host)
	request := fetches[0]
	if !strings.Contains(request.JSONBody, "Страница 2/2") || !strings.Contains(request.JSONBody, "step:call-1:card") {
		t.Fatalf("details %s", request.JSONBody)
	}
	update.Callback = json.RawMessage(`{"callback_id":"cb-restore","payload":"step:call-1:card","user":{"user_id":42}}`)
	if err := adapter.handleCallback(context.Background(), client, update); err != nil {
		t.Fatal(err)
	}
	fetches = maxFetches(t, host)
	if len(fetches) != 4 || !strings.Contains(fetches[2].JSONBody, "Подробности") || !strings.Contains(fetches[3].URL, "/answers?callback_id=cb-restore") {
		t.Fatalf("card restore was not edited and acknowledged: %+v", fetches)
	}
}

func TestMAXStepDetailsAreIsolatedByMessage(t *testing.T) {
	ctx := context.Background()
	midA := "mid-a-" + strings.Repeat("a", 256)
	host := &maxFailingHost{fail: func(request messenger.HostRequest) error {
		if request.Operation == "kv.get" || request.Operation == "kv.put" {
			var body struct {
				Key string `json:"key"`
			}
			if err := json.Unmarshal(request.Data, &body); err != nil {
				return err
			}
			if body.Key == "" || len(body.Key) > 256 {
				return errors.New("kv requires a nonempty key of at most 256 bytes")
			}
		}
		return nil
	}}
	host.Fetch = func(request messenger.FetchRequest) messenger.FetchResponse {
		if request.Method != "POST" || !strings.Contains(request.URL, "/messages?") {
			return messenger.FetchResponse{Status: 200}
		}
		mid := "mid-b"
		if strings.Contains(request.URL, "chat_id=7") {
			mid = midA
		}
		return messenger.FetchResponse{Status: 200, Base64: base64.StdEncoding.EncodeToString([]byte(`{"message":{"body":{"mid":"` + mid + `"}}}`))}
	}
	client := messenger.NewClient(host, messenger.Channel{Name: "demo/main"})
	adapter := &maxAdapter{}
	for _, chat := range []string{"7", "8"} {
		request := messenger.StepRequest{TurnID: "turn-" + chat, Peer: messenger.Peer{TargetID: "chat:" + chat}, Step: messenger.Step{ToolCallID: "reused-call", Text: "output for chat " + chat, Seq: 1}}
		response, err := adapter.Step(ctx, client, request)
		if err != nil || response.MessageKey == "" {
			t.Fatalf("step response %+v, error %v", response, err)
		}
		if chat == "7" {
			request.MessageKey = response.MessageKey
			request.Step.Seq = 2
			request.Step.Text = "updated output for chat 7"
			if _, err := adapter.Step(ctx, client, request); err != nil {
				t.Fatal(err)
			}
		}
	}
	host.Calls = nil
	update := maxUpdate{MessageID: midA, Callback: json.RawMessage(`{"callback_id":"cb-1","payload":"step:reused-call:0","user":{"user_id":42}}`)}
	if err := adapter.handleCallback(ctx, client, update); err != nil {
		t.Fatal(err)
	}
	fetches := maxFetches(t, &host.Host)
	if len(fetches) != 2 || !strings.Contains(fetches[0].JSONBody, "updated output for chat 7") || strings.Contains(fetches[0].JSONBody, "output for chat 8") {
		t.Fatalf("wrong details for the original card: %+v", fetches)
	}
	for _, tc := range []struct{ mid, call string }{{midA, "wrong-call"}, {"unknown-mid", "reused-call"}, {"", "reused-call"}} {
		host.Calls = nil
		update.MessageID = tc.mid
		update.Callback = json.RawMessage(`{"callback_id":"cb-reject","payload":"step:` + tc.call + `:0","user":{"user_id":42}}`)
		if err := adapter.handleCallback(ctx, client, update); err != nil {
			t.Fatal(err)
		}
		if fetches := maxFetches(t, &host.Host); len(fetches) != 1 || !strings.Contains(fetches[0].URL, "/answers?") {
			t.Fatalf("step details should be rejected for %+v: %+v", tc, fetches)
		}
	}
}

func TestMAXStepOverflowUsesOneSummary(t *testing.T) {
	host := &testutil.Host{Fetch: func(request messenger.FetchRequest) messenger.FetchResponse {
		mid := "mid-visible"
		if strings.Contains(request.JSONBody, "Ещё ") {
			mid = "mid-overflow"
		}
		return messenger.FetchResponse{Status: 200, Base64: base64.StdEncoding.EncodeToString([]byte(`{"message":{"body":{"mid":"` + mid + `"}}}`))}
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
	before := len(maxFetches(t, host))
	request := messenger.StepRequest{TurnID: "turn-1", MessageKey: "mid-overflow", Step: messenger.Step{ToolCallID: "call-13", Seq: 2, Status: "completed", Text: "hidden result"}}
	if _, err := adapter.Step(context.Background(), client, request); err != nil {
		t.Fatal(err)
	}
	if got := len(maxFetches(t, host)); got != before {
		t.Fatalf("a hidden step overwrote the overflow summary: %+v", host.LastFetch(t))
	}
	for key, value := range host.KV {
		if strings.Contains(string(value), `"tool_call_id":"call-13"`) || strings.Contains(string(value), "hidden result") {
			t.Fatalf("hidden step persisted in %s: %s", key, value)
		}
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
	update := maxUpdate{UpdateType: "message_callback", Callback: json.RawMessage(`{"callback_id":"cb-1","payload":"command:model:test/model","user":{"user_id":42}}`)}
	if err := adapter.handleCallback(context.Background(), client, update); err != nil {
		t.Fatal(err)
	}
	fetches := maxFetches(t, host)
	if len(fetches) != 3 || !strings.Contains(fetches[1].JSONBody, "Model switched to test/model") || !strings.Contains(fetches[2].URL, "/answers?callback_id=cb-1") {
		t.Fatalf("command was not applied and acknowledged: %+v", fetches)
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
	if err := adapter.handleCallback(context.Background(), client, update); err != nil {
		t.Fatalf("a failed keyboard edit blocked the answer: %v", err)
	}
	if request := host.LastFetch(t); !strings.Contains(request.URL, "/answers?callback_id=cb-1") {
		t.Fatalf("callback not acknowledged: %+v", request)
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
	answers := 0
	for _, call := range host.Calls {
		if call.Operation == "channel.answer" {
			answers++
		}
	}
	if answers != 1 || edits != 2 {
		t.Fatalf("answers %d, edits %d", answers, edits)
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

func TestMAXFileAmbiguousPostIsNotReplayable(t *testing.T) {
	host := &testutil.Host{Fetch: func(request messenger.FetchRequest) messenger.FetchResponse {
		if strings.Contains(request.URL, "/uploads?") {
			return messenger.FetchResponse{Status: 200, Base64: base64.StdEncoding.EncodeToString([]byte(`{"url":"https://upload.example","token":"token"}`))}
		}
		return messenger.FetchResponse{Status: 503, Base64: base64.StdEncoding.EncodeToString([]byte(`{"code":"gateway.error","message":"not attachment.not.ready"}`))}
	}}
	adapter := &maxAdapter{}
	_, err := adapter.SendFile(context.Background(), testutil.Client(host, nil), messenger.FileRequest{Key: "file-1"})
	var failure *messenger.Failure
	if !errors.As(err, &failure) || failure.Code != "http_503" || !failure.Transient || failure.Replayable {
		t.Fatalf("ambiguous post failure: %#v", err)
	}
}

type maxFailingHost struct {
	testutil.Host
	fail func(messenger.HostRequest) error
}

func (h *maxFailingHost) Call(ctx context.Context, request messenger.HostRequest) (json.RawMessage, error) {
	if err := h.fail(request); err != nil {
		return nil, err
	}
	return h.Host.Call(ctx, request)
}

func TestMAXCustomAnswerKeepsMarkerUntilAccepted(t *testing.T) {
	ctx := context.Background()
	key := maxCustomKey(messenger.Peer{UserID: "42"})
	host := &maxFailingHost{}
	failure := &messenger.Failure{Code: "network_error", Transient: true}
	answers := 0
	host.fail = func(request messenger.HostRequest) error {
		if request.Operation == "channel.answer" {
			answers++
			if value := string(host.KV[key]); value != `"ask-1"` {
				t.Errorf("marker at answer attempt is %s", value)
			}
			if answers == 1 {
				return failure
			}
		}
		if request.Operation == "channel.deliver" {
			t.Error("custom answer fell through as a prompt")
		}
		return nil
	}
	client := messenger.NewClient(host, messenger.Channel{Name: "demo/main"})
	if err := client.KVPut(ctx, key, "ask-1"); err != nil {
		t.Fatal(err)
	}
	adapter := &maxAdapter{}
	update := maxUpdate{UpdateType: "message_created", Message: json.RawMessage(`{"sender":{"user_id":42},"body":{"mid":"m1","text":"my answer"}}`)}
	if err := adapter.handleUpdate(ctx, client, update); !errors.Is(err, failure) {
		t.Fatalf("first attempt: %v", err)
	}
	if err := adapter.handleUpdate(ctx, client, update); err != nil {
		t.Fatal(err)
	}
	if value := string(host.KV[key]); answers != 2 || value != `""` {
		t.Fatalf("answers %d, marker after acceptance %s", answers, value)
	}
}

func BenchmarkMAXClipLargeOutput(b *testing.B) {
	text := strings.Repeat("sample.txt 🙂 ", 20000)
	for b.Loop() {
		clipMAXText(text, maxStepPreviewText)
	}
}

func TestMAXSendPreservesLiteralTemplateText(t *testing.T) {
	host := &testutil.Host{}
	adapter := &maxAdapter{}
	text := `example ${MAX_BOT_TOKEN}`
	if _, err := adapter.Send(context.Background(), testutil.Client(host, nil), messenger.SendRequest{Text: text}); err != nil {
		t.Fatal(err)
	}
	request := host.LastFetch(t)
	var body struct {
		Text string `json:"text"`
	}
	if err := json.Unmarshal([]byte(request.JSONBody), &body); err != nil || body.Text != text || strings.Contains(request.JSONBody, "${") {
		t.Fatalf("JSON text was not escaped and preserved: %s (%v)", request.JSONBody, err)
	}
	if request.Headers["Authorization"] != "${MAX_BOT_TOKEN}" {
		t.Fatalf("authorization marker changed: %v", request.Headers)
	}
}

func TestMAXDownloadRejectsTemplatedURL(t *testing.T) {
	host := &testutil.Host{}
	adapter := &maxAdapter{}
	var attachment maxAttachment
	attachment.Type = "file"
	attachment.Payload.URL = `https://media.example/${MAX_BOT_TOKEN}`
	if _, err := adapter.download(context.Background(), testutil.Client(host, nil), attachment); err == nil {
		t.Fatal("expected media URL to be rejected")
	}
	if fetches := maxFetches(t, host); len(fetches) != 0 {
		t.Fatalf("unexpected fetch for rejected media URL: %v", fetches)
	}
}

func TestMAXForbiddenCustomAnswerIsNotDeliveredAsPrompt(t *testing.T) {
	ctx := context.Background()
	host := &maxFailingHost{fail: func(request messenger.HostRequest) error {
		if request.Operation == "channel.answer" {
			return &messenger.Failure{Code: "permission_denied"}
		}
		return nil
	}}
	client := messenger.NewClient(host, messenger.Channel{Name: "demo/main"})
	key := maxCustomKey(messenger.Peer{UserID: "42"})
	if err := client.KVPut(ctx, key, "ask-1"); err != nil {
		t.Fatal(err)
	}
	adapter := &maxAdapter{}
	update := maxUpdate{UpdateType: "message_created", Message: json.RawMessage(`{"sender":{"user_id":42},"body":{"mid":"m1","text":"forbidden answer"}}`)}
	if err := adapter.handleUpdate(ctx, client, update); err != nil {
		t.Fatal(err)
	}
	for _, call := range host.Calls {
		if call.Operation == "channel.deliver" {
			t.Fatal("forbidden answer fell through as a prompt")
		}
	}
	if marker := string(host.KV[key]); marker != `""` {
		t.Fatalf("forbidden card still captures text: %s", marker)
	}
}

func TestMAXStepCacheFitsHostValueLimit(t *testing.T) {
	ctx := context.Background()
	host := &testutil.Host{}
	client := testutil.Client(host, nil)
	step := messenger.Step{ToolCallID: "call", Text: strings.Repeat("\x00", 256<<10)}
	for _, mid := range []string{"oldest", "newest"} {
		if err := saveMAXStep(ctx, client, mid, step); err != nil {
			t.Fatal(err)
		}
	}
	if size := len(host.KV[maxStepDetailsKey]); size == 0 || size > 64<<10 {
		t.Fatalf("cached KV value is %d bytes", size)
	}
	var saved []maxSavedStep
	if err := client.KVGet(ctx, maxStepDetailsKey, &saved); err != nil {
		t.Fatal(err)
	}
	if len(saved) != 1 || !strings.HasSuffix(saved[0].Step.Text, "…") || len(saved[0].Step.Text) > 8<<10 {
		t.Fatal("oversized details were not truncated and the older entry was not evicted")
	}
}
