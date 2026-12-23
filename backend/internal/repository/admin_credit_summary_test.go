package repository

import (
	"testing"
	"time"
	"yingce/backend/internal/model"
)

func TestAdminCreditSummaryReadOnlyAndSources(t *testing.T) {
	r, db := fundingTestRepo(t)
	_, gift := fundingState(t, r, db)
	now := gift.PeriodStart.Add(time.Hour)
	reward := gift
	reward.ID, reward.Kind = "reward", model.RewardTopup
	reward.AvailableMicrocredits, reward.ConsumedMicrocredits, reward.ReservedMicrocredits = 300, 200, 100
	if err := db.Create(&reward).Error; err != nil {
		t.Fatal(err)
	}
	other := reward
	other.ID, other.UserID = "other", "another-user"
	if err := db.Create(&other).Error; err != nil {
		t.Fatal(err)
	}
	summary, err := r.AdminCreditSummary("u", now)
	if err != nil || summary.Gift.Available != 600 || summary.Rewards.Available != 300 || summary.Rewards.Consumed != 200 || summary.Rewards.Reserved != 100 {
		t.Fatalf("summary %+v: %v", summary, err)
	}
	summary, err = r.AdminCreditSummary("u", gift.PeriodEnd)
	if err != nil || summary.Gift.Available != 0 || summary.Gift.Expired != 600 || summary.Rewards.Expired != 300 || summary.Rewards.Reserved != 100 {
		t.Fatalf("expired %+v: %v", summary, err)
	}
	summary, err = r.AdminCreditSummary("u", gift.PeriodStart.Add(-time.Second))
	if err != nil || summary.Gift.Pending != 600 || summary.Gift.Available != 0 {
		t.Fatalf("future %+v: %v", summary, err)
	}
	_, unchanged := fundingState(t, r, db)
	if unchanged.AvailableMicrocredits != 600 || unchanged.ExpiredMicrocredits != 0 {
		t.Fatal("admin read mutated grant")
	}
	var count int64
	db.Model(&model.CreditGrant{}).Count(&count)
	if count != 3 {
		t.Fatalf("admin read issued grant: %d", count)
	}
}
