package main

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	"github.com/EvilFreelancer/coddy-agent/sdk/messenger"
	"github.com/coddy-project/coddy-extentions/messenger-extensions/testutil"
)

func TestExpressGetsTokenAndSendsBotXNotification(t *testing.T) {
	calls := 0
	host := &testutil.Host{Fetch: func(request messenger.FetchRequest) messenger.FetchResponse {
		calls++
		if calls == 1 {
			return messenger.FetchResponse{Status: 200, Base64: "eyJzdGF0dXMiOiJvayIsInJlc3VsdCI6InRva2VuIn0="}
		}
		return messenger.FetchResponse{Status: 200, Base64: "eyJzdGF0dXMiOiJvayIsInJlc3VsdCI6eyJzeW5jX2lkIjoic3luYy0xIn19"}
	}}
	client := testutil.Client(host, map[string]string{"base_url": "https://express.example", "bot_id": "bot-1"})
	adapter := &expressAdapter{}
	response, err := adapter.Send(context.Background(), client, messenger.SendRequest{Peer: messenger.Peer{UserID: "u1", TargetID: "chat-1"}, Text: "hello"})
	if err != nil || response.MessageKey != "sync-1" {
		t.Fatalf("response %+v, err %v", response, err)
	}
	request := host.LastFetch(t)
	if request.Headers["Authorization"] != "Bearer token" || request.URL != "https://express.example/api/v4/botx/notifications/direct" {
		t.Fatalf("request %+v", request)
	}
}

func TestExpressRevokedTokenRefresh(t *testing.T) {
	for _, file := range []bool{false, true} {
		for _, retryStatus := range []int{200, 401} {
			t.Run(fmt.Sprintf("file=%t/retry=%d", file, retryStatus), func(t *testing.T) {
				calls := 0
				host := &testutil.Host{KV: map[string]json.RawMessage{"express-token": json.RawMessage(`"revoked"`)}}
				host.Fetch = func(req messenger.FetchRequest) messenger.FetchResponse {
					calls++
					switch calls {
					case 1:
						if req.Headers["Authorization"] != "Bearer revoked" {
							t.Fatalf("first authorization: %v", req.Headers)
						}
						return messenger.FetchResponse{Status: 401}
					case 2:
						if string(host.KV["express-token"]) == `"revoked"` || req.Method != "GET" {
							t.Fatalf("token was not invalidated before refresh: %v, %v", host.KV, req)
						}
						return expressJSON(200, `{"status":"ok","result":"fresh"}`)
					case 3:
						if req.Headers["Authorization"] != "Bearer fresh" || (req.JSONBody == "" || strings.Contains(req.JSONBody, `"data":"data:application/octet-stream;base64,YQ=="`) != file) {
							t.Fatalf("retry request: %+v", req)
						}
						return expressJSON(retryStatus, `{"status":"ok","result":{"sync_id":"s"}}`)
					default:
						t.Fatal("retried more than once")
						return messenger.FetchResponse{}
					}
				}
				client := messenger.NewClient(expressFileHost{host}, messenger.Channel{Settings: map[string]string{"base_url": "https://express.example", "bot_id": "bot"}})
				var response messenger.SendResponse
				var err error
				a := &expressAdapter{}
				if file {
					response, err = a.SendFile(context.Background(), client, messenger.FileRequest{Handle: "blob"})
				} else {
					response, err = a.Send(context.Background(), client, messenger.SendRequest{})
				}
				if calls != 3 || (err != nil) != (retryStatus == 401) || (retryStatus == 200 && response.MessageKey != "s") {
					t.Fatalf("calls %d, response %+v, error %v", calls, response, err)
				}
				cached := string(host.KV["express-token"])
				if (retryStatus == 401 && cached == `"fresh"`) || (retryStatus == 200 && cached != `"fresh"`) {
					t.Fatalf("cached token: %s", cached)
				}
			})
		}
	}
}

func TestExpressAppErrorDoesNotRefreshToken(t *testing.T) {
	host := &testutil.Host{KV: map[string]json.RawMessage{"express-token": json.RawMessage(`"valid"`)}, Fetch: func(messenger.FetchRequest) messenger.FetchResponse {
		return expressJSON(200, `{"status":"error","result":{"sync_id":"s"}}`)
	}}
	client := testutil.Client(host, map[string]string{"base_url": "https://express.example"})
	a := &expressAdapter{}
	if _, err := a.Send(context.Background(), client, messenger.SendRequest{}); err == nil {
		t.Fatal("accepted app error")
	}
	for _, call := range host.Calls {
		if call.Operation == "kv.put" || call.Operation == "crypto.hmac" {
			t.Fatalf("unexpected refresh after application error: %v", call)
		}
	}
}

func TestExpressWebhookWarnsForFailedAndUntrustedAttachments(t *testing.T) {
	host := &testutil.Host{Fetch: func(req messenger.FetchRequest) messenger.FetchResponse {
		switch req.URL {
		case "https://CDN.example/good":
			return messenger.FetchResponse{Status: 200, Handle: "good"}
		case "https://cdn.example/failed":
			return messenger.FetchResponse{Status: 302, Handle: "failure"}
		case "https://cdn.example/empty":
			return messenger.FetchResponse{Status: 200}
		default:
			t.Fatalf("fetched untrusted URL %q", req.URL)
			return messenger.FetchResponse{}
		}
	}}
	client := testutil.Client(host, map[string]string{"base_url": "https://express.example", "trusted_media_hosts": " extra.example, cdn.example "})
	body := `{"body":"live","attachments":[{"url":"https://CDN.example/good"},{"url":"http://cdn.example/insecure"},{"url":"https://express.example/not-configured"},{"url":"https://cdn.example.evil/bad"},{"url":"https://name@cdn.example/bad"},{"url":"https://cdn.example/${EXPRESS_SECRET_KEY}"}],"reply_to":{"body":"quoted","attachments":[{"url":"https://cdn.example/failed"},{"url":"https://cdn.example/empty"}]}}`
	response, err := (&expressAdapter{}).Webhook(context.Background(), client, messenger.WebhookRequest{Base64: base64.StdEncoding.EncodeToString([]byte(body))})
	if err != nil || string(response.Data) != `{"status":"ok"}` {
		t.Fatalf("callback %+v, %v", response, err)
	}
	for _, call := range host.Calls {
		if call.Operation == "channel.deliver" {
			var delivery messenger.Delivery
			if err := json.Unmarshal(call.Data, &delivery); err != nil {
				t.Fatal(err)
			}
			m := delivery.Message
			if m.Text != "live\n\n[Attachment could not be downloaded.]" || len(m.Attachments) != 1 || m.Attachments[0].Handle != "good" || m.ReplyTo == nil || m.ReplyTo.Text != "quoted\n\n[Attachment could not be downloaded.]" || len(m.ReplyTo.Attachments) != 0 {
				t.Fatalf("message %+v", m)
			}
			return
		}
	}
	t.Fatal("no delivery")
}

func expressJSON(status int, body string) messenger.FetchResponse {
	return messenger.FetchResponse{Status: status, Base64: base64.StdEncoding.EncodeToString([]byte(body))}
}

type expressFileHost struct{ *testutil.Host }

func (h expressFileHost) Call(ctx context.Context, req messenger.HostRequest) (json.RawMessage, error) {
	if req.Operation == "blob.read" {
		return json.RawMessage(`{"base64":"YQ==","size":1}`), nil
	}
	return h.Host.Call(ctx, req)
}

func TestExpressFileRejectsOversizeBeforeReading(t *testing.T) {
	host := &testutil.Host{}
	_, err := (&expressAdapter{}).SendFile(context.Background(), testutil.Client(host, nil), messenger.FileRequest{Size: expressFileLimit + 1})
	if err == nil || len(host.Calls) != 0 {
		t.Fatalf("error %v, host calls %v", err, host.Calls)
	}
}

func TestExpressMediaURLDefaultsToPlatformHost(t *testing.T) {
	client := testutil.Client(&testutil.Host{}, map[string]string{"base_url": "https://express.example/api"})
	if !expressMediaURL(client, "https://EXPRESS.example/file") || expressMediaURL(client, "https://expreſs.example/file") {
		t.Fatal("platform hostname validation failed")
	}
}

func TestExpressFileBoundsBlobReadWithoutReportedSize(t *testing.T) {
	host := &testutil.Host{}
	reads := 0
	client := messenger.NewClient(expressCallFunc(func(ctx context.Context, req messenger.HostRequest) (json.RawMessage, error) {
		if req.Operation != "blob.read" {
			return host.Call(ctx, req)
		}
		reads++
		size := 1
		if reads == 1 {
			size = expressFileLimit
		}
		return json.Marshal(map[string]any{"base64": base64.StdEncoding.EncodeToString(make([]byte, size)), "size": expressFileLimit + 1})
	}), messenger.Channel{})
	_, err := (&expressAdapter{}).SendFile(context.Background(), client, messenger.FileRequest{Handle: "blob"})
	if err == nil || reads != 2 || len(host.Calls) != 0 {
		t.Fatalf("error %v, reads %d, other calls %v", err, reads, host.Calls)
	}
}

type expressCallFunc func(context.Context, messenger.HostRequest) (json.RawMessage, error)

func (call expressCallFunc) Call(ctx context.Context, req messenger.HostRequest) (json.RawMessage, error) {
	return call(ctx, req)
}
