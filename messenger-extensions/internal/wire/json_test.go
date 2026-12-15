package wire

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/coddy-project/coddy-extentions/messenger-extensions/testutil"
)

func TestTextIsNotASecretTemplate(t *testing.T) {
	host := &testutil.Host{}
	client := testutil.Client(host, nil)
	text := `hello ${MAX_BOT_TOKEN} ${BLOB_BASE64} \u0024{BITRIX_BOT_TOKEN}`
	if err := JSON(t.Context(), client, "POST", "https://example.test", nil, map[string]string{"text": text}, nil); err != nil {
		t.Fatal(err)
	}
	body := host.LastFetch(t).JSONBody
	var decoded map[string]string
	if strings.Contains(body, "${") || json.Unmarshal([]byte(body), &decoded) != nil || decoded["text"] != text {
		t.Errorf("unsafe or altered data: %s", body)
	}
}

func TestOnlyExplicitMarkersAreExpanded(t *testing.T) {
	for _, name := range []string{"${BLOB_BASE64}", "${BITRIX_BOT_TOKEN}"} {
		raw, err := Marshal(map[string]any{"field": Marker(name), "text": name, "literal": `\u0024{BLOB_BASE64}`})
		if err != nil {
			t.Fatal(err)
		}
		var got map[string]string
		if json.Unmarshal([]byte(strings.ReplaceAll(string(raw), name, "test-value")), &got) != nil || got["field"] != "test-value" || got["text"] != name || got["literal"] != `\u0024{BLOB_BASE64}` {
			t.Fatalf("unexpected template %s", raw)
		}
	}
}
