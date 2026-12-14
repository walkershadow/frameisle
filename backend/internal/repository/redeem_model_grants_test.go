package repository

import (
	"errors"
	"sync"
	"testing"
	"time"
	"yingce/backend/internal/model"
)

func TestRedeemModelGrantAtomicScopeAndExpiry(t *testing.T) {
	repo, db := fundingTestRepo(t)
	if err := db.AutoMigrate(&model.RedeemBatch{}, &model.RedeemCode{}); err != nil {
		t.Fatal(err)
	}
	if err := db.Delete(&model.CreditGrant{}, "id = ?", "g").Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Model(&model.CreditAccount{}).Where("user_id = ?", "u").Update("available_microcredits", 0).Error; err != nil {
		t.Fatal(err)
	}
	batch := model.RedeemBatch{ID: "batch", AllowedCapability: model.RedeemCapabilityModels, AllowedModelIDs: []string{"cm"}, GrantValidityDays: 30, OnePerUser: true, CreatedBy: "admin"}
	codes := []model.RedeemCode{{ID: "code1", BatchID: batch.ID, CodeHash: "hash1", Status: model.RedeemCodeUnused, AmountMicrocredits: 600}, {ID: "code2", BatchID: batch.ID, CodeHash: "hash2", Status: model.RedeemCodeUnused, AmountMicrocredits: 600}}
	if err := repo.CreateRedeemBatch(&batch, codes); err != nil {
		t.Fatal(err)
	}
	started := time.Now()
	account, err := repo.RedeemCode("u", "hash1", "")
	if err != nil || account.AvailableMicrocredits != 0 || account.ImageAvailableMicrocredits != 0 || account.VideoAvailableMicrocredits != 0 {
		t.Fatalf("account %+v %v", account, err)
	}
	var grant model.CreditGrant
	if err := db.First(&grant, "id = ?", "code1").Error; err != nil {
		t.Fatal(err)
	}
	if grant.Kind != "redeem" || grant.AvailableMicrocredits != 600 || grant.PeriodEnd.Before(started.Add(30*24*time.Hour)) || grant.PeriodEnd.After(time.Now().Add(30*24*time.Hour)) {
		t.Fatalf("grant %+v", grant)
	}
	if _, err := repo.RedeemCode("u", "hash1", ""); !errors.Is(err, ErrRedeemCodeInvalid) {
		t.Fatalf("replay %v", err)
	}
	if _, err := repo.RedeemCode("u", "hash2", ""); !errors.Is(err, ErrRedeemBatchAlreadyRedeemed) {
		t.Fatalf("batch limit %v", err)
	}
	wrong := fundingOrder("wrong-redeem", 100)
	wrong.ChannelModelID = "other"
	if err := repo.ReserveBillingOrder(wrong); err == nil {
		t.Fatal("wrong model spent grant")
	}
	if err := repo.ReserveBillingOrder(fundingOrder("right-redeem", 200)); err != nil {
		t.Fatal(err)
	}
	if err := db.Model(&model.CreditGrant{}).Where("id = ?", grant.ID).Updates(map[string]any{"period_start": time.Now().Add(-31 * 24 * time.Hour), "period_end": time.Now().Add(-24 * time.Hour)}).Error; err != nil {
		t.Fatal(err)
	}
	if err := repo.ReserveBillingOrder(fundingOrder("expired-redeem", 100)); err == nil {
		t.Fatal("expired grant spent")
	}
	// Invalid grant scope must roll back the code consumption and ledger.
	bad := model.RedeemBatch{ID: "invalid", AllowedCapability: model.RedeemCapabilityModels, GrantValidityDays: 30}
	if err := repo.CreateRedeemBatch(&bad, []model.RedeemCode{{ID: "bad-code", BatchID: bad.ID, CodeHash: "bad", Status: model.RedeemCodeUnused, AmountMicrocredits: 10}}); err != nil {
		t.Fatal(err)
	}
	if _, err := repo.RedeemCode("u", "bad", ""); err == nil {
		t.Fatal("invalid scope accepted")
	}
	var code model.RedeemCode
	if err := db.First(&code, "id = ?", "bad-code").Error; err != nil {
		t.Fatal(err)
	}
	if code.Status != model.RedeemCodeUnused {
		t.Fatal("failed grant consumed code")
	}
	var count int64
	if err := db.Model(&model.CreditLedgerEntry{}).Where("redeem_code_id = ?", "bad-code").Count(&count).Error; err != nil {
		t.Fatal(err)
	}
	if count != 0 {
		t.Fatal("failed grant retained ledger")
	}
	rows, _, err := repo.AdminRedeemBatches("", "", 10, 0)
	if err != nil {
		t.Fatal(err)
	}
	for _, row := range rows {
		if row.ID == batch.ID && (len(row.AllowedModelIDs) != 1 || row.GrantValidityDays != 30) {
			t.Fatal("scope missing from batch list")
		}
	}
}

func TestRedeemModelGrantPostgresConcurrentCode(t *testing.T) {
	db := newBillingTerminalDB(t, "postgres")
	if err := db.AutoMigrate(&model.RedeemBatch{}, &model.RedeemCode{}, &model.CreditGrant{}, &model.CreditLedgerEntry{}); err != nil {
		t.Fatal(err)
	}
	repo := New(db)
	batch := model.RedeemBatch{ID: "batch", AllowedCapability: model.RedeemCapabilityModels, AllowedModelIDs: []string{"cm"}, GrantValidityDays: 30}
	if err := repo.CreateRedeemBatch(&batch, []model.RedeemCode{{ID: "code", BatchID: batch.ID, CodeHash: "hash", Status: model.RedeemCodeUnused, AmountMicrocredits: 600}}); err != nil {
		t.Fatal(err)
	}
	results := make(chan error, 2)
	var wg sync.WaitGroup
	for _, user := range []string{"first", "second"} {
		wg.Add(1)
		go func(user string) { defer wg.Done(); _, err := repo.RedeemCode(user, "hash", ""); results <- err }(user)
	}
	wg.Wait()
	close(results)
	successes := 0
	for err := range results {
		if err == nil {
			successes++
		} else if !errors.Is(err, ErrRedeemCodeInvalid) {
			t.Fatal(err)
		}
	}
	if successes != 1 {
		t.Fatalf("successes %d", successes)
	}
	var count int64
	if err := db.Model(&model.CreditGrant{}).Count(&count).Error; err != nil {
		t.Fatal(err)
	}
	if count != 1 {
		t.Fatalf("grants %d", count)
	}
}
