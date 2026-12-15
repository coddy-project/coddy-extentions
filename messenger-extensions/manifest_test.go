package messenger_test

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestMessengerManifestsDeclareAPI3Channels(t *testing.T) {
	for _, name := range []string{"max", "yandex", "vkteams", "viber", "express", "express-botx", "bitrix24", "command-example"} {
		t.Run(name, func(t *testing.T) {
			data, err := os.ReadFile(filepath.Join(name, "manifest.json"))
			if err != nil {
				t.Fatal(err)
			}
			var manifest struct {
				API     int    `json:"api"`
				ID      string `json:"id"`
				Backend struct {
					Entry string `json:"entry"`
					ABI   int    `json:"abi"`
					Net   struct {
						Hosts  []string `json:"hosts"`
						CAFile string   `json:"ca_file"`
					} `json:"net"`
				} `json:"backend"`
				Contributes struct {
					Channels []struct {
						ID       string          `json:"id"`
						Driver   string          `json:"driver"`
						Features map[string]bool `json:"features"`
					} `json:"channels"`
				} `json:"contributes"`
			}
			if err := json.Unmarshal(data, &manifest); err != nil {
				t.Fatal(err)
			}
			if manifest.API != 3 || manifest.ID == "" || manifest.Backend.Entry != "backend.wasm" || manifest.Backend.ABI != 1 {
				t.Fatalf("invalid backend manifest: %+v", manifest)
			}
			if len(manifest.Contributes.Channels) != 1 || manifest.Contributes.Channels[0].ID != "main" || manifest.Contributes.Channels[0].Driver != "messenger" {
				t.Fatalf("invalid channels: %+v", manifest.Contributes.Channels)
			}
			if name == "max" {
				for _, feature := range []string{"steps", "stream"} {
					if !manifest.Contributes.Channels[0].Features[feature] {
						t.Fatalf("MAX does not enable %s", feature)
					}
				}
				if manifest.Contributes.Channels[0].Features["reasoning"] {
					t.Fatal("MAX enables reasoning by default")
				}
				if manifest.Backend.Net.CAFile != "mincifry-root.crt" || len(manifest.Backend.Net.Hosts) < 4 {
					t.Fatalf("MAX network policy is incomplete: %+v", manifest.Backend.Net)
				}
				if _, err := os.Stat(filepath.Join(name, "mincifry-root.crt")); err != nil {
					t.Fatal(err)
				}
			}
			if _, err := os.Stat(filepath.Join(name, "main_wasm.go")); err != nil {
				t.Fatal(err)
			}
		})
	}
}
