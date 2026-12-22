package app

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestTaskEditableProjectionPreservesInputsWithoutSecrets(t *testing.T) {
	raw := `{"mode":"video","config":{"apiKey":"secret-token","baseUrl":"https://private.example","channelId":"private-channel","videoSeconds":"10","vquality":"720p","size":"9:16"},"referenceImages":[{"storageKey":"resource:ref-1","url":"https://signed.example?token=hidden","width":720}]}`
	output := publicTaskInputJSON(raw)
	for _, secret := range []string{"secret-token", "private.example", "private-channel", "signed.example", "hidden", "apiKey"} {
		if strings.Contains(output, secret) {
			t.Fatalf("leaked %s", secret)
		}
	}
	if again := publicTaskInputJSON(output); again != output {
		t.Fatalf("lost settings on second projection: %s", again)
	}
	var decoded map[string]any
	if err := json.Unmarshal([]byte(output), &decoded); err != nil {
		t.Fatal(err)
	}
	edit := decoded["editable"].(map[string]any)
	if edit["complete"] != true || edit["parameters"].(map[string]any)["videoSeconds"] != "10" || len(edit["references"].([]any)) != 1 {
		t.Fatal(output)
	}
	incomplete := publicTaskInputJSON(`{"mode":"video","config":{},"referenceImages":[{"url":"https://signed.example"}]}`)
	if !strings.Contains(incomplete, `"complete":false`) {
		t.Fatal(incomplete)
	}
	masked := publicTaskInputJSON(`{"mode":"image","config":{},"mask":{"storageKey":"resource:mask"}}`)
	if !strings.Contains(masked, `"complete":false`) {
		t.Fatal(masked)
	}
}
