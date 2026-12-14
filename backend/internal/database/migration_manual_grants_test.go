package database

import (
	"testing"
	"time"
	"yingce/backend/internal/model"
)

func TestManualGrantMigrationPreservesDailyUniqueness(t *testing.T) {
	db, err := Open(Config{Driver: "sqlite", DSN: "file:manual-grants-v121?mode=memory&cache=shared"})
	if err != nil {
		t.Fatal(err)
	}
	if err := db.AutoMigrate(&model.CreditGrant{}); err != nil {
		t.Fatal(err)
	}
	if err := db.Exec("DROP INDEX idx_credit_grant_day").Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Exec("CREATE UNIQUE INDEX idx_credit_grant_day ON credit_grants (user_id,kind,business_day)").Error; err != nil {
		t.Fatal(err)
	}
	start := time.Now().UTC().Truncate(24 * time.Hour)
	grant := model.CreditGrant{ID: "daily-1", UserID: "u", Kind: "daily", BusinessDay: start.Format("2006-01-02"), PolicyID: "p", PeriodStart: start, PeriodEnd: start.Add(24 * time.Hour), ScopeSnapshot: `{}`, GrantedMicrocredits: 50, AvailableMicrocredits: 50}
	if err := db.Create(&grant).Error; err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if err := migrateManualRestrictedGrants(db); err != nil {
			t.Fatal(err)
		}
	}
	grant.ID = "daily-2"
	if err := db.Create(&grant).Error; err == nil {
		t.Fatal("daily duplicate accepted")
	}
	grant.Kind = "manual"
	grant.ID = "manual-1"
	if err := db.Create(&grant).Error; err != nil {
		t.Fatal(err)
	}
	grant.ID = "manual-2"
	if err := db.Create(&grant).Error; err != nil {
		t.Fatal(err)
	}
	var original model.CreditGrant
	if err := db.First(&original, "id = ?", "daily-1").Error; err != nil || original.AvailableMicrocredits != 50 {
		t.Fatal("original gift changed")
	}
}
