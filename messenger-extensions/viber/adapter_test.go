package main

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"strings"
	"testing"

	"github.com/EvilFreelancer/coddy-agent/sdk/messenger"
	"github.com/coddy-project/coddy-extentions/messenger-extensions/testutil"
)

func TestViberFileUsesPublishedURLAndReceiver(t *testing.T) {
	host := &testutil.Host{Fetch: func(messenger.FetchRequest) messenger.FetchResponse {
		return messenger.FetchResponse{Status: 200, Base64: base64.StdEncoding.EncodeToString([]byte(`{"status":0,"message_token":42}`))}
	}}
	client := testutil.Client(host, map[string]string{"public_base_url": "https://bot.example"})
	adapter := &viberAdapter{}
	response, err := adapter.SendFile(context.Background(), client, messenger.FileRequest{
		Peer: messenger.Peer{UserID: "u1"}, Handle: "blob-1", Name: "report.pdf", Kind: "document", Size: 6,
	})
	if err != nil || response.MessageKey != "42" {
		t.Fatalf("response %+v, err %v", response, err)
	}
	request := host.LastFetch(t)
	if request.URL != "https://chatapi.viber.com/pa/send_message" || request.Headers["X-Viber-Auth-Token"] != "${VIBER_AUTH_TOKEN}" {
		t.Fatalf("request %+v", request)
	}
	if request.JSONBody == "" || !strings.Contains(request.JSONBody, "https://bot.example/coddy/extensions/demo/blobs/token") || !strings.Contains(request.JSONBody, `"receiver":"u1"`) {
		t.Fatalf("body %q", request.JSONBody)
	}
}

func TestViberWebhookWarnsForFailedAndUntrustedMedia(t *testing.T) {
	for _, tc := range []struct {
		name, trust, media, reply string
		downloads                 int
	}{
		{"default host", "", "https://chatapi.viber.com/broken", "https://viber.com/blocked", 1},
		{"custom host", "cdn.example, other.example", "https://other.example/broken", "http://cdn.example/insecure", 1},
		{"reject credentials and sibling", "", "https://name@chatapi.viber.com/blocked", "https://chatapi.viber.com.evil/blocked", 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			calls := 0
			host := &testutil.Host{Fetch: func(req messenger.FetchRequest) messenger.FetchResponse {
				calls++
				if !strings.HasSuffix(req.URL, "/broken") {
					t.Fatalf("fetched untrusted URL %q", req.URL)
				}
				return messenger.FetchResponse{Status: 404, Handle: "failure"}
			}}
			client := testutil.Client(host, map[string]string{"trusted_media_hosts": tc.trust})
			body := `{"event":"message","message":{"type":"picture","text":"live","media":"` + tc.media + `","reply_to_message":{"type":"file","text":"quoted","media":"` + tc.reply + `"}}}`
			response, err := (&viberAdapter{}).Webhook(context.Background(), client, messenger.WebhookRequest{Base64: base64.StdEncoding.EncodeToString([]byte(body))})
			if err != nil || string(response.Data) != `{"status":0}` || calls != tc.downloads {
				t.Fatalf("callback %+v, %v, fetches %d", response, err, calls)
			}
			for _, call := range host.Calls {
				if call.Operation == "channel.deliver" {
					var delivery messenger.Delivery
					if err := json.Unmarshal(call.Data, &delivery); err != nil {
						t.Fatal(err)
					}
					m := delivery.Message
					if m.Text != "live\n\n[Attachment could not be downloaded.]" || len(m.Attachments) != 0 || m.ReplyTo == nil || m.ReplyTo.Text != "quoted\n\n[Attachment could not be downloaded.]" || len(m.ReplyTo.Attachments) != 0 {
						t.Fatalf("message %+v", m)
					}
					return
				}
			}
			t.Fatal("no delivery")
		})
	}
}

func TestViberRejectsAppErrorAndMissingStatus(t *testing.T) {
	for _, body := range []string{`{"status":6}`, `{}`} {
		t.Run(body, func(t *testing.T) {
			host := &testutil.Host{Fetch: func(messenger.FetchRequest) messenger.FetchResponse {
				return messenger.FetchResponse{Status: 200, Base64: base64.StdEncoding.EncodeToString([]byte(body))}
			}}
			client := testutil.Client(host, map[string]string{"public_base_url": "https://bot.example"})
			a := &viberAdapter{}
			if _, err := a.Send(context.Background(), client, messenger.SendRequest{}); err == nil {
				t.Error("text send accepted app error")
			}
			if _, err := a.SendFile(context.Background(), client, messenger.FileRequest{}); err == nil {
				t.Error("file send accepted app error")
			}
		})
	}
}
