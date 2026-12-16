package app

import (
	"strings"
	"testing"

	"yingce/backend/internal/model"
	"yingce/backend/internal/repository"
)

func TestAdminCreateRedeemBatchAllowedCapability(t *testing.T) {
	db := newSQLiteTestDB(t)
	if err := db.AutoMigrate(&model.SystemSetting{}, &model.User{}, &model.CreditAccount{}, &model.RewardPolicy{}, &model.DailyGrantPolicy{}, &model.CreditGrant{}, &model.CreditLedgerEntry{}, &model.BillingOrder{}, &model.PaymentOrder{}, &model.RedeemBatch{}, &model.RedeemCode{}, &model.AdminAuditEvent{}); err != nil {
		t.Fatal(err)
	}
	svc := &Service{repo: repository.New(db), dataDir: t.TempDir()}
	admin := &model.User{ID: "admin-1", Username: "admin", Role: model.UserRoleAdmin, Status: model.UserStatusActive}
	user := &model.User{ID: "user-1", Username: "user", Role: model.UserRoleUser, Status: model.UserStatusActive}
	if err := db.Create(user).Error; err != nil {
		t.Fatal(err)
	}

	if _, err := svc.AdminCreateRedeemBatch(admin, CreateRedeemBatchRequest{
		AmountMicrocredits: 10_000_000, Count: 1, AllowedCapability: "audio",
	}); err == nil {
		t.Fatal("expected error for unsupported allowedCapability")
	}

	created, err := svc.AdminCreateRedeemBatch(admin, CreateRedeemBatchRequest{
		AmountMicrocredits: 300_000_000,
		Count:              2,
		Note:               "图片体验券",
		OnePerUser:         true,
		AllowedCapability:  model.RedeemCapabilityImage,
	})
	if err != nil {
		t.Fatalf("AdminCreateRedeemBatch() error = %v", err)
	}
	if created.Batch.AllowedCapability != model.RedeemCapabilityImage {
		t.Fatalf("created AllowedCapability = %q, want image", created.Batch.AllowedCapability)
	}

	page, err := svc.AdminRedeemBatchPage(admin, AdminListQuery{Page: 1, Limit: 10})
	if err != nil || len(page.Batches) != 1 || page.Batches[0].AllowedCapability != model.RedeemCapabilityImage {
		t.Fatalf("AdminRedeemBatchPage() got batches=%+v err=%v", page, err)
	}

	account, err := svc.RedeemCredits(user, created.Codes[0], "127.0.0.1")
	if err != nil {
		t.Fatalf("RedeemCredits() error = %v", err)
	}
	if account.ImageAvailableMicrocredits != 300_000_000 || account.AvailableMicrocredits != 0 {
		t.Fatalf("redeemed image account = %+v, want image=300000000 general=0", account)
	}

	wallet, err := svc.Wallet(user, "income", 1, 10)
	if err != nil || len(wallet.Entries) == 0 {
		t.Fatalf("Wallet() entries=%+v err=%v", wallet, err)
	}
	note := wallet.Entries[0].Note
	if !strings.Contains(note, "仅限图片") {
		t.Fatalf("wallet income note = %q, want substring 仅限图片", note)
	}
}

func TestAdminCreateAndRedeemModelBatch(t *testing.T) {
	db := newSQLiteTestDB(t)
	if err := db.AutoMigrate(&model.SystemSetting{}, &model.User{}, &model.CreditAccount{}, &model.CreditGrant{}, &model.CreditLedgerEntry{}, &model.RedeemBatch{}, &model.RedeemCode{}, &model.AdminAuditEvent{}, &model.ModelChannel{}, &model.ChannelModel{}); err != nil {
		t.Fatal(err)
	}
	svc := &Service{repo: repository.New(db), dataDir: t.TempDir()}
	admin := &model.User{ID: "admin", Role: model.UserRoleAdmin, Status: model.UserStatusActive}
	user := &model.User{ID: "recipient", Username: "recipient", Role: model.UserRoleUser, Status: model.UserStatusActive}
	db.Create(user)
	db.Create(&model.ModelChannel{ID: "c", Scope: model.ChannelScopeSystem, Enabled: true})
	db.Create(&model.ChannelModel{ID: "cm", ChannelID: "c", ModelKey: "video", Capability: "video", Enabled: true})
	req := CreateRedeemBatchRequest{AmountMicrocredits: 50 * CreditScale, Count: 1, AllowedCapability: model.RedeemCapabilityModels, AllowedModelIDs: []string{"cm"}, GrantValidityDays: 30}
	if _, err := svc.AdminCreateRedeemBatch(user, req); err == nil {
		t.Fatal("non-admin created batch")
	}
	created, err := svc.AdminCreateRedeemBatch(admin, req)
	if err != nil {
		t.Fatal(err)
	}
	account, err := svc.RedeemCredits(user, created.Codes[0], "")
	if err != nil || account.AvailableMicrocredits != 0 {
		t.Fatalf("redeem %+v %v", account, err)
	}
	var grant model.CreditGrant
	if err := db.First(&grant, "user_id = ?", user.ID).Error; err != nil {
		t.Fatal(err)
	}
	if grant.Kind != "redeem" || grant.AvailableMicrocredits != 50*CreditScale || !strings.Contains(grant.ScopeSnapshot, `"cm"`) {
		t.Fatalf("grant %+v", grant)
	}
	page, err := svc.AdminRedeemBatchPage(admin, AdminListQuery{Page: 1, Limit: 10})
	if err != nil || len(page.Batches) != 1 || len(page.Batches[0].AllowedModelIDs) != 1 || page.Batches[0].GrantValidityDays != 30 {
		t.Fatalf("batch page %+v %v", page, err)
	}
}
