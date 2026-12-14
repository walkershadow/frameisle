package repository

import (
	"errors"
	"sync"
	"testing"
	"time"
	"yingce/backend/internal/model"
)

func TestManualRestrictedGrantIdempotencyScopeAndAudit(t *testing.T) {
	repo, db := fundingTestRepo(t)
	if err := db.AutoMigrate(&model.AdminAuditEvent{}); err != nil {
		t.Fatal(err)
	}
	if err := db.Delete(&model.CreditGrant{}, "id = ?", "g").Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Model(&model.CreditAccount{}).Where("user_id = ?", "u").Update("available_microcredits", 0).Error; err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC()
	grant := model.CreditGrant{ID: "manual-1", UserID: "u", Kind: "manual", BusinessDay: now.Format("2006-01-02"), PolicyID: "manual", PeriodStart: now, PeriodEnd: now.Add(time.Hour), ScopeSnapshot: `{"capabilities":[],"modelIds":["cm"]}`, GrantedMicrocredits: 600, AvailableMicrocredits: 600, CreatedBy: "admin"}
	audit := model.AdminAuditEvent{ID: "audit-1", ActorUserID: "admin", TargetID: "u"}
	if _, err := repo.CreateManualCreditGrant(&grant, &audit); err != nil {
		t.Fatal(err)
	}
	if _, err := repo.CreateManualCreditGrant(&grant, &audit); err != nil {
		t.Fatal(err)
	}
	changed := grant
	changed.GrantedMicrocredits = 700
	changed.AvailableMicrocredits = 700
	if _, err := repo.CreateManualCreditGrant(&changed, &audit); !errors.Is(err, ErrManualGrantConflict) {
		t.Fatalf("conflict: %v", err)
	}
	second := grant
	second.ID = "manual-2"
	audit.ID = "audit-2"
	if _, err := repo.CreateManualCreditGrant(&second, &audit); err != nil {
		t.Fatalf("second same-day gift: %v", err)
	}
	var count int64
	db.Model(&model.AdminAuditEvent{}).Count(&count)
	if count != 2 {
		t.Fatalf("audits %d", count)
	}
	failed := grant
	failed.ID = "manual-rollback"
	if _, err := repo.CreateManualCreditGrant(&failed, &audit); err == nil {
		t.Fatal("duplicate audit should roll back grant")
	}
	db.Model(&model.CreditGrant{}).Where("id = ?", failed.ID).Count(&count)
	if count != 0 {
		t.Fatal("unaudited grant survived")
	}
	wrong := fundingOrder("wrong-manual", 100)
	wrong.ChannelModelID = "other"
	if err := repo.ReserveBillingOrder(wrong); err == nil {
		t.Fatal("out-of-scope model used gift")
	}
	if err := repo.ReserveBillingOrder(fundingOrder("use-manual", 200)); err != nil {
		t.Fatal(err)
	}
	var grants []model.CreditGrant
	db.Where("kind = ?", "manual").Find(&grants)
	var available, reserved int64
	for _, g := range grants {
		available += g.AvailableMicrocredits
		reserved += g.ReservedMicrocredits
	}
	if available != 1000 || reserved != 200 {
		t.Fatalf("funding %d %d", available, reserved)
	}
	account, err := repo.CreditAccount("u")
	if err != nil || account.AvailableMicrocredits != 0 {
		t.Fatal("ordinary balance changed")
	}
}

func TestManualGrantPostgresConcurrentIdempotencyAndDaily(t *testing.T) {
	db := newBillingTerminalDB(t, "postgres")
	if err := db.AutoMigrate(&model.CreditGrant{}, &model.AdminAuditEvent{}, &model.DailyGrantPolicy{}, &model.User{}); err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC().Truncate(time.Millisecond)
	if err := db.Create(&model.User{ID: "recipient", Username: "recipient", Status: model.UserStatusActive}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&model.DailyGrantPolicy{ID: "daily-policy", Version: 1, Enabled: true, Timezone: "UTC", AmountMicrocredits: 10, Capabilities: []string{"video"}, EffectiveFrom: now.Add(-time.Hour)}).Error; err != nil {
		t.Fatal(err)
	}
	repo := New(db)
	grant := model.CreditGrant{ID: "same-request", UserID: "recipient", Kind: "manual", BusinessDay: now.Format("2006-01-02"), PolicyID: "manual", PeriodStart: now, PeriodEnd: now.Add(time.Hour), ScopeSnapshot: `{"capabilities":[],"modelIds":["cm"]}`, GrantedMicrocredits: 600, AvailableMicrocredits: 600, CreatedBy: "admin"}
	var wg sync.WaitGroup
	results := make(chan error, 8)
	for range 8 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			copy := grant
			audit := model.AdminAuditEvent{ID: newRepositoryID(), ActorUserID: "admin", TargetID: grant.UserID}
			_, err := repo.CreateManualCreditGrant(&copy, &audit)
			results <- err
		}()
	}
	wg.Wait()
	close(results)
	for err := range results {
		if err != nil {
			t.Fatal(err)
		}
	}
	var count int64
	db.Model(&model.CreditGrant{}).Where("kind = ?", "manual").Count(&count)
	if count != 1 {
		t.Fatalf("manual grants %d", count)
	}
	db.Model(&model.AdminAuditEvent{}).Count(&count)
	if count != 1 {
		t.Fatalf("audits %d", count)
	}
	for range 2 {
		balance, err := repo.CreditBalance("recipient", now)
		if err != nil || balance.Restricted.Available != "610" {
			t.Fatalf("daily/manual balance %+v %v", balance, err)
		}
	}
	db.Model(&model.CreditGrant{}).Where("kind = ?", "daily").Count(&count)
	if count != 1 {
		t.Fatalf("daily grants %d", count)
	}
}
