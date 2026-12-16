package handler

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	"yingce/backend/internal/auth"
	"yingce/backend/internal/database"
	"yingce/backend/internal/model"
	"yingce/backend/internal/repository"
	"yingce/backend/internal/service"
)

func TestDailyGrantPolicyAndWalletHTTP(t *testing.T) {
	t.Setenv("REDIS_URL", "")
	gin.SetMode(gin.TestMode)
	dir := t.TempDir()
	db, err := gorm.Open(sqlite.Open(filepath.Join(dir, "external.db")), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	if err := database.MigrateSchema(db); err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&model.User{ID: "external-user", Username: "external-user", Status: model.UserStatusActive, Role: model.UserRoleUser}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&model.AuthSession{ID: "external-session", UserID: "external-user", TokenHash: auth.HashToken("fixture"), ExpiresAt: time.Now().Add(time.Hour)}).Error; err != nil {
		t.Fatal(err)
	}
	svc := service.New(repository.New(db), dir)
	ConfigureRuntime(svc)
	t.Cleanup(func() { ConfigureRuntime(nil); svc.Close(); sqlDB, _ := db.DB(); _ = sqlDB.Close() })
	router := gin.New()
	RegisterFinanceRoutes(router.Group("/api"), svc)

	request := func(method, path, body, cookie, token string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		if cookie != "" {
			req.AddCookie(&http.Cookie{Name: auth.SessionCookieName, Value: cookie})
		}
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		return rec
	}
	cookie := "external-session.fixture"
	if err := db.Create(&model.User{ID: "other-user", Username: "other-user", Status: model.UserStatusActive, Role: model.UserRoleAdmin}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&model.AuthSession{ID: "other-session", UserID: "other-user", TokenHash: auth.HashToken("other"), ExpiresAt: time.Now().Add(time.Hour)}).Error; err != nil {
		t.Fatal(err)
	}
	adminCookie := "other-session.other"
	t.Run("RewardPolicy", func(t *testing.T) {
		path := "/api/admin/reward-policy"
		body := `{"version":0,"enabled":true,"tiers":[{"threshold":300000,"bonus":30000}]}`
		for _, tc := range []struct {
			method, cookie, body string
			code                 int
		}{
			{"GET", "", "", 401}, {"GET", cookie, "", 403}, {"PATCH", cookie, body, 403}, {"GET", adminCookie, "", 200},
			{"PATCH", adminCookie, strings.Replace(body, "300000", "1", 1), 400},
			{"PATCH", adminCookie, body, 200}, {"PATCH", adminCookie, body, 409},
			{"PATCH", adminCookie, `{"version":1,"enabled":false,"tiers":[{"threshold":1,"bonus":1}]}`, 200},
		} {
			if rec := request(tc.method, path, tc.body, tc.cookie, ""); rec.Code != tc.code {
				t.Fatalf("expected %d got %d %s", tc.code, rec.Code, rec.Body.String())
			}
		}
		if rec := request("GET", "/api/wallet", "", adminCookie, ""); rec.Code != 200 || !strings.Contains(rec.Body.String(), `"threshold":300000`) {
			t.Fatalf("current month changed: %s", rec.Body.String())
		}
	})
	if rec := request("PATCH", "/api/admin/daily-grant-policy", `{"timezone":"UTC"}`, adminCookie, ""); rec.Code != 400 {
		t.Fatalf("missing required fields: %d", rec.Code)
	}
	for _, path := range []string{"/api/wallet", "/api/admin/daily-grant-policy"} {
		if rec := request("GET", path, "", "", ""); rec.Code != 401 {
			t.Fatalf("anonymous %s: %d", path, rec.Code)
		}
	}
	if rec := request("GET", "/api/admin/daily-grant-policy", "", cookie, ""); rec.Code != 403 {
		t.Fatalf("member read: %d", rec.Code)
	}
	payload := `{"version":0,"enabled":false,"timezone":"UTC","amountMicrocredits":1000000,"capabilities":["video"],"modelIds":[]}`
	if rec := request("PATCH", "/api/admin/daily-grant-policy", payload, cookie, ""); rec.Code != 403 {
		t.Fatalf("member write: %d", rec.Code)
	}
	if rec := request("GET", "/api/admin/daily-grant-policy", "", adminCookie, ""); rec.Code != 200 || !strings.Contains(rec.Body.String(), `"enabled":false`) {
		t.Fatalf("default: %s", rec.Body.String())
	}
	if rec := request("PATCH", "/api/admin/daily-grant-policy", payload, adminCookie, ""); rec.Code != 200 {
		t.Fatalf("save: %d %s", rec.Code, rec.Body.String())
	}
	if rec := request("PATCH", "/api/admin/daily-grant-policy", payload, adminCookie, ""); rec.Code != 409 {
		t.Fatalf("stale: %d %s", rec.Code, rec.Body.String())
	}
	enable := strings.Replace(strings.Replace(payload, `"enabled":false`, `"enabled":true`, 1), `"version":0`, `"version":1`, 1)
	if rec := request("PATCH", "/api/admin/daily-grant-policy", enable, adminCookie, ""); rec.Code != 200 {
		t.Fatalf("enabled: %d", rec.Code)
	}
	if rec := request("PATCH", "/api/admin/daily-grant-policy", strings.Replace(payload, `"version":0`, `"version":2`, 1), adminCookie, ""); rec.Code != 200 {
		t.Fatalf("disable: %d", rec.Code)
	}
	if err := db.Create(&model.CreditAccount{UserID: "external-user", AvailableMicrocredits: 9007199254740993}).Error; err != nil {
		t.Fatal(err)
	}
	start := time.Now().UTC().Truncate(24 * time.Hour)
	grant := model.CreditGrant{ID: "grant", UserID: "external-user", Kind: "daily", BusinessDay: start.Add(-24 * time.Hour).Format("2006-01-02"), PolicyID: "test", PolicyVersion: 1, PeriodStart: start.Add(-24 * time.Hour), PeriodEnd: start, ScopeSnapshot: `{"capabilities":["video"],"modelIds":[]}`, GrantedMicrocredits: 1000000, AvailableMicrocredits: 1000000}
	if err := db.Create(&grant).Error; err != nil {
		t.Fatal(err)
	}
	rec := request("GET", "/api/wallet?user_id=other-user", "", cookie, "")
	if rec.Code != 200 || rec.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("wallet: %d %s", rec.Code, rec.Body.String())
	}
	var response struct {
		Data struct {
			Balance service.ExternalCreditBalance `json:"balance"`
		} `json:"data"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &response); err != nil {
		t.Fatal(err)
	}
	balance := response.Data.Balance
	if balance.Ordinary.Available != "9007199254740993" || balance.Restricted.Available != "0" || len(balance.Grants) != 1 || balance.Grants[0].Expired != "1000000" {
		t.Fatalf("balance: %+v", balance)
	}
	var count int64
	db.Model(&model.CreditGrant{}).Count(&count)
	if count != 1 {
		t.Fatal("read issued grants")
	}
}
