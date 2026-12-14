package canvas

import (
	"encoding/json"
	"fmt"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	"path/filepath"
	"strings"
	"testing"
	"yingce/backend/internal/model"
	"yingce/backend/internal/repository"
)

func TestUserCanvasLibraryPageKeepsBoundedMediaURLs(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "preview.db")), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	if err := db.AutoMigrate(&model.CanvasProject{}); err != nil {
		t.Fatal(err)
	}
	service := New(repository.New(db), nil)
	cases := []struct {
		value string
		keep  bool
	}{
		{"https://frameisle.example/inspirations/canvas/ugc-product.jpg", true},
		{"/inspirations/canvas/ugc-product.mp4", true},
		{"https://cdn.example/preview.jpg?version=2", true},
		{"data:image/png;base64," + strings.Repeat("a", 5000), false},
		{"blob:https://example.com/id", false},
		{"javascript:alert(1)", false},
		{"https://user:password@example.com/a.jpg", false},
		{"https://example.com/" + strings.Repeat("a", 2048), false},
		{"//example.com/a.jpg", false},
		{"/\\example.com/a.jpg", false},
		{"secret-inline-media", false},
	}
	for index, tc := range cases {
		id := fmt.Sprintf("url-%02d", index)
		payload, err := json.Marshal(map[string]any{"nodes": []any{
			map[string]any{"id": "image", "type": "image", "metadata": map[string]any{"content": tc.value, "prompt": "secret-prompt"}},
			map[string]any{"id": "video", "type": "video", "metadata": map[string]any{"storageKey": "resource:video", "previewContent": tc.value}},
		}})
		if err != nil {
			t.Fatal(err)
		}
		if err := db.Create(&model.CanvasProject{ID: id, UserID: "owner", Title: id, PayloadJSON: string(payload)}).Error; err != nil {
			t.Fatal(err)
		}
	}
	if err := db.Create(&model.CanvasProject{ID: "foreign", UserID: "other", Title: "Foreign", PayloadJSON: `{}`}).Error; err != nil {
		t.Fatal(err)
	}
	page, err := service.UserCanvasProjectsPage("owner", 1, 999, "", "", "name")
	if err != nil || len(page.Projects) != len(cases) || page.PageSize != 50 || page.Total != int64(len(cases)) {
		t.Fatalf("page: %+v %v", page, err)
	}
	for index, project := range page.Projects {
		for nodeIndex, field := range []string{"content", "previewContent"} {
			metadata := project.PreviewNodes[nodeIndex]["metadata"].(map[string]any)
			value, exists := metadata[field]
			if exists != cases[index].keep || exists && value != cases[index].value {
				t.Fatalf("case %d %s: %#v", index, field, metadata)
			}
			if _, exists := metadata["prompt"]; exists {
				t.Fatal("prompt leaked into summary")
			}
			if nodeIndex == 1 && metadata["storageKey"] != "resource:video" {
				t.Fatal("resource reference lost")
			}
		}
	}
}
