package packages_test

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/EvilFreelancer/coddy-agent/internal/extensions"
)

// Exercise the installed ZIPs, not just the native Go adapters and fake SDK host.
func TestMessengerPackages(t *testing.T) {
	home := t.TempDir()
	store := extensions.NewStore(home)
	runtime, err := extensions.NewRuntime(home)
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		if err := runtime.Close(t.Context()); err != nil {
			t.Error(err)
		}
	}()
	host := &extensions.LocalHost{Home: home}
	for _, name := range []string{"max", "vkteams", "yandex", "viber", "express", "express-botx", "bitrix24", "command-example"} {
		t.Run(name, func(t *testing.T) {
			data, err := os.ReadFile(filepath.Join(os.Getenv("PACKAGE_DIR"), name+".zip"))
			if err != nil {
				t.Fatal(err)
			}
			entry, err := store.Install(data)
			if err != nil {
				t.Fatal(err)
			}
			entry, err = store.SetEnabled(entry.ID, entry.SHA256, true)
			if err != nil {
				t.Fatal(err)
			}
			payload := map[string]any{"channel": entry.ID + "/main", "text": "hello"}
			raw, err := runtime.Invoke(t.Context(), entry, "channel.measure", payload, host)
			var result struct {
				OK    bool
				Units int
			}
			if err != nil || json.Unmarshal(raw, &result) != nil || !result.OK || result.Units != 5 {
				t.Fatalf("measure: %s (%v)", raw, err)
			}
			if name == "max" {
				testMAXService(t, runtime, entry, host)
				return
			}
			if name != "vkteams" && name != "yandex" {
				return
			}
			t.Setenv("VK_TEAMS_TOKEN", "test-credential")
			t.Setenv("YANDEX_OAUTH_TOKEN", "test-credential")
			const text = "hello & bye ${YANDEX_OAUTH_TOKEN}"
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if name == "yandex" {
					var body struct{ Text string }
					if json.NewDecoder(r.Body).Decode(&body) != nil || body.Text != text || r.Header.Get("Authorization") != "OAuth test-credential" {
						t.Error("Yandex must substitute only the authorization header, not user text")
					}
					_, _ = io.WriteString(w, `{"ok":true,"message_id":123}`)
					return
				}
				if r.URL.Path != "/messages/sendText" || r.URL.Query().Get("token") != "test-credential" || r.URL.Query().Get("text") != text {
					t.Error("unexpected VK endpoint, credential or text")
				}
				_, _ = io.WriteString(w, `{"ok":true,"msgId":"123"}`)
			}))
			defer server.Close()
			payload["settings"] = map[string]string{"base_url": server.URL}
			payload["text"] = text
			payload["conversation"] = "user:42"
			raw, err = runtime.Invoke(t.Context(), entry, "channel.send", payload, host)
			var sent struct {
				OK  bool
				Key string `json:"message_key"`
			}
			if err != nil || json.Unmarshal(raw, &sent) != nil || !sent.OK || sent.Key != "123" {
				t.Fatalf("send: %s (%v)", raw, err)
			}
		})
	}
}

// Poll the installed guest once. Keep storage real so the next instance
// must recover the MAX dialog id from the service's KV writes.
func testMAXService(t *testing.T, runtime *extensions.Runtime, entry extensions.Entry, local *extensions.LocalHost) {
	t.Helper()
	channel := entry.Contributes.Channels[0]
	if channel.Settings["help_text"] == "" || channel.Limits.Resolved().TypingIntervalMS != 4000 {
		t.Fatal("missing MAX settings")
	}
	for _, key := range []string{"tool_failure_text", "approval_requested_text"} {
		if strings.TrimSpace(channel.Settings[key]) == "" {
			t.Fatalf("missing MAX notice %s", key)
		}
	}
	const updates = `{"marker":5,"updates":[
		{"update_type":"bot_started","chat_id":17,"user":{"user_id":99}},
		{"update_type":"message_created","message":{"sender":{"user_id":42},"recipient":{"chat_type":"dialog","chat_id":987},"body":{"mid":"m1","text":"/help"}}},
		{"update_type":"message_created","message":{"sender":{"user_id":42},"recipient":{"chat_type":"chat","chat_id":7},"body":{"mid":"m2","text":"/resume sess_a"}}},
		{"update_type":"message_callback","message":{"recipient":{"chat_type":"chat","chat_id":7},"body":{"mid":"card"}},"callback":{"callback_id":"denied","user":{"user_id":99},"payload":"history:sess_a:0"}},
		{"update_type":"message_callback","message":{"recipient":{"chat_type":"chat","chat_id":7},"body":{"mid":"card"}},"callback":{"callback_id":"allowed","user":{"user_id":42},"payload":"history:sess_a:0"}}
	]}`
	var checks, commands, replies, typing, cards, edits, acks int
	host := extensions.HostFunc(func(ctx context.Context, req extensions.HostRequest) (json.RawMessage, error) {
		switch req.Operation {
		case "channel.admins":
			return json.RawMessage(`{"admins":[]}`), nil
		case "channel.admitted":
			checks++
			var target struct {
				Channel string
				Peer    struct {
					UserID string `json:"user_id"`
				}
			}
			if json.Unmarshal(req.Data, &target) != nil || target.Channel != "max-messenger/main" {
				t.Errorf("bad target %s", req.Data)
			}
			return json.Marshal(map[string]bool{"admitted": target.Peer.UserID == "42"})
		case "channel.command":
			commands++
			var command struct {
				Message struct{ Name, Arguments string }
				Peer    struct {
					ChatID string `json:"chat_id"`
				}
			}
			if err := json.Unmarshal(req.Data, &command); err != nil {
				return nil, err
			}
			switch command.Message.Name {
			case "help":
				return json.Marshal(map[string]any{"ok": true, "kind": "answer", "text": channel.Settings["help_text"]})
			case "resume":
				return json.RawMessage(`{"ok":true,"kind":"answer","text":"Resumed Winter","session_id":"sess_a"}`), nil
			case "history":
				if command.Peer.ChatID != "7" || command.Message.Arguments != "sess_a 0" || cards != 1 || acks != 1 {
					t.Errorf("unexpected history read %s", req.Data)
				}
				return json.RawMessage(`{"ok":true,"kind":"answer","session_id":"sess_a","history":{"title":"Winter","total":1,"pages":1,"text":"User: first question"}}`), nil
			default:
				t.Errorf("unexpected command %s", req.Data)
				return nil, nil
			}
		case "time.sleep":
			return json.RawMessage(`{"cancelled":true}`), nil
		case "net.fetch":
			var fetch struct {
				URL  string
				Body string `json:"json_body"`
			}
			if err := json.Unmarshal(req.Data, &fetch); err != nil {
				return nil, err
			}
			body := "{}"
			switch {
			case strings.Contains(fetch.URL, "/updates?"):
				body = updates
			case strings.Contains(fetch.URL, "/messages?") && strings.Contains(fetch.URL, "user_id=42") && strings.Contains(fetch.Body, "/context"):
				replies++
			case strings.Contains(fetch.URL, "/messages?chat_id=7") && strings.Contains(fetch.Body, "history:sess_a:0") && !strings.Contains(fetch.Body, "first question"):
				cards++
			case strings.Contains(fetch.URL, "/messages?message_id=card") && strings.Contains(fetch.Body, "first question"):
				edits++
			case strings.Contains(fetch.URL, "/answers?callback_id="):
				acks++
			case strings.HasSuffix(fetch.URL, "/chats/987/actions") && strings.Contains(fetch.Body, "typing_on"):
				typing++
			default:
				t.Errorf("unexpected MAX call %s", fetch.URL)
			}
			return json.Marshal(map[string]any{"status": 200, "base64": base64.StdEncoding.EncodeToString([]byte(body))})
		case "kv.get", "kv.put":
			return local.Call(ctx, req)
		default:
			t.Errorf("unexpected operation %s", req.Operation)
			return nil, nil
		}
	})
	payload := map[string]any{"channel": "max-messenger/main", "settings": channel.Settings}
	service, err := runtime.NewService(entry, extensions.ServiceOptions{Operation: "channel.serve", Payload: payload, Host: host})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := service.Run(t.Context()); err != nil {
		t.Fatal(err)
	}
	payload["conversation"] = "user:42"
	payload["active"] = true
	if _, err := runtime.Invoke(t.Context(), entry, "channel.typing", payload, host); err != nil {
		t.Fatal(err)
	}
	if cards != 1 || edits != 1 || acks != 2 {
		t.Fatalf("cards=%d edits=%d acks=%d", cards, edits, acks)
	}
	if checks != 5 || commands != 3 || replies != 1 || typing != 1 {
		t.Fatalf("checks=%d commands=%d replies=%d typing=%d", checks, commands, replies, typing)
	}
}
