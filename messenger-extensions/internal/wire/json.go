// Package wire separates messenger data from host-side JSON templates.
package wire

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"

	"github.com/EvilFreelancer/coddy-agent/sdk/messenger"
)

// Marker denotes a trusted placeholder, never a message or filename.
type Marker string

func (m Marker) MarshalJSON() ([]byte, error) {
	switch m {
	case "${BLOB_BASE64}", "${BITRIX_BOT_TOKEN}":
		// A normal Go string cannot produce this escape: json.Marshal doubles
		// a literal backslash. Restore only these complete fields after escaping.
		return []byte(`"\u0024` + string(m[1:]) + `"`), nil
	default:
		return nil, errors.New("unsupported messenger template marker")
	}
}

func Marshal(value any) ([]byte, error) {
	data, err := json.Marshal(value)
	if err != nil {
		return nil, err
	}
	data = bytes.ReplaceAll(data, []byte(`${`), []byte(`\u0024\u007b`))
	data = bytes.ReplaceAll(data, []byte(`"\u0024{`), []byte(`"${`))
	return data, nil
}

func JSON(ctx context.Context, client *messenger.Client, method, address string, headers map[string]string, body, result any) error {
	if body == nil {
		return client.JSON(ctx, method, address, headers, nil, result)
	}
	data, err := Marshal(body)
	if err != nil {
		return err
	}
	return client.JSON(ctx, method, address, headers, json.RawMessage(data), result)
}
