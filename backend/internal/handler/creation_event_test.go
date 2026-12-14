package handler

import (
	"fmt"
	"github.com/google/uuid"
	"net/http"
	"testing"
	"yingce/backend/internal/model"
)

func TestCreationEventRoutesAuthAndStrictPayload(t *testing.T) {
	router, db := siteTrafficHandlerFixture(t)
	if err := db.AutoMigrate(&model.CreationEvent{}); err != nil {
		t.Fatal(err)
	}
	RegisterCreationEventRoutes(router.Group("/api"), runtimeService)
	body := fmt.Sprintf(`{"id":%q,"event":"model_selected","capability":"video","modelId":"MODEL_1"}`, uuid.NewString())
	for _, tc := range []struct {
		role, body, contentType string
		want                    int
	}{
		{"", body, "application/json", http.StatusUnauthorized},
		{"user", body, "text/plain", http.StatusUnsupportedMediaType},
		{"user", body[:len(body)-1] + `,"userId":"admin"}`, "application/json", http.StatusBadRequest},
		{"user", body + ` {}`, "application/json", http.StatusBadRequest},
		{"user", body, "application/json", http.StatusOK},
	} {
		got := siteTrafficRequest(router, "POST", "/creation/events", tc.body, "", ""+tc.contentType, tc.role)
		if got.Code != tc.want {
			t.Fatalf("status %d want %d: %s", got.Code, tc.want, got.Body.String())
		}
	}
	var rows []model.CreationEvent
	if err := db.Find(&rows).Error; err != nil || len(rows) != 1 || rows[0].UserID != "user" {
		t.Fatalf("rows %+v err %v", rows, err)
	}
	for _, tc := range []struct {
		role string
		want int
	}{{"user", http.StatusForbidden}, {"admin", http.StatusOK}} {
		got := siteTrafficRequest(router, "GET", "/admin/users/user/creation-events", "", "", "", tc.role)
		if got.Code != tc.want {
			t.Fatalf("read %d want %d: %s", got.Code, tc.want, got.Body.String())
		}
	}
}
