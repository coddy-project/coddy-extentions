package packages_test

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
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
