package repository

import (
	"testing"
	"time"
	"yingce/backend/internal/model"
)

func TestRewardPaymentSnapshotAndExpiry(t *testing.T) {
	db := openPaymentTestDB(t)
	if err := db.AutoMigrate(&model.CreditGrant{}, &model.DailyGrantPolicy{}); err != nil {
		t.Fatal(err)
	}
	r := New(db)
	const c = rewardScale
	product := model.TopupProduct{ID: "p", Enabled: true, CreditsMicrocredits: 110000 * c, RewardMicrocredits: 10000 * c, RewardDays: 90}
	order := model.PaymentOrder{ID: "o", UserID: "u", ProductID: "p", IdempotencyKey: "idem", MerchantOrderNo: "merchant", ProviderID: "provider", AmountFen: 100000, Currency: "USD", ChargeAmountFen: 100000, ChargeCurrency: "USD", CreditsMicrocredits: product.CreditsMicrocredits, RewardMicrocredits: product.RewardMicrocredits, RewardDays: 90, Status: model.PaymentOrderPending}
	for _, row := range []any{&product, &model.CreditAccount{UserID: "u", AvailableMicrocredits: 123}} {
		if err := db.Create(row).Error; err != nil {
			t.Fatal(err)
		}
	}
	if _, created, err := r.CreatePaymentOrderWithProductReservation(&order); err != nil || !created {
		t.Fatal(err)
	}
	if err := db.Model(&product).Updates(map[string]any{"reward_microcredits": 0, "reward_days": 0}).Error; err != nil {
		t.Fatal(err)
	}
	for i := range 2 {
		_, created, err := r.CompletePaymentOrder("provider", "merchant", PaymentEvidence{AmountFen: 100000, Currency: "USD", ProviderTradeNo: "trade"})
		if err != nil || created != (i == 0) {
			t.Fatalf("attempt %d created %v err %v", i, created, err)
		}
	}
	var ledger model.CreditLedgerEntry
	if err := db.First(&ledger).Error; err != nil || ledger.AmountMicrocredits != 100000*c {
		t.Fatalf("ledger %+v %v", ledger, err)
	}
	b, err := r.CreditBalance("u", time.Now())
	if err != nil || len(b.Grants) != 1 || b.Ordinary.Available != "100000000123" || b.Restricted.Available != "10000000000" || b.Grants[0].Kind != model.RewardTopup {
		t.Fatalf("balance %+v %v", b, err)
	}
	history, _, e := r.WalletHistory("u", "income", 10, 0)
	if e != nil || len(history) != 1 || history[0].CreditsMicrocredits != 100000*c || history[0].RewardMicrocredits != 10000*c {
		t.Fatal(history, e)
	}
	g := b.Grants[0]
	if !g.ExpiresAt.Equal(g.StartsAt.AddDate(0, 0, 90)) {
		t.Fatal(g)
	}
	b, err = r.CreditBalance("u", g.ExpiresAt)
	if err != nil || b.Restricted.Available != "0" || b.Ordinary.Available != "100000000123" {
		t.Fatalf("expiry %+v %v", b, err)
	}
}

func TestRewardsUseExistingFundingAndRefund(t *testing.T) {
	r, db := fundingTestRepo(t)
	if err := db.AutoMigrate(&model.PaymentOrder{}); err != nil {
		t.Fatal(err)
	}
	_, gift := fundingState(t, r, db)
	reward := gift
	reward.ID = "a-before-gift"
	reward.Kind = model.RewardTopup
	if err := db.Create(&reward).Error; err != nil {
		t.Fatal(err)
	}
	if err := r.ReserveBillingOrder(fundingOrder("one", 800)); err != nil {
		t.Fatal(err)
	}
	account, gift := fundingState(t, r, db)
	if gift.ReservedMicrocredits != 600 || account.AvailableMicrocredits != 1000 {
		t.Fatal("same-expiry gift was not used first")
	}
	if err := r.RefundBillingOrder("one", "cancel"); err != nil {
		t.Fatal(err)
	}
	if err := db.First(&reward).Error; err != nil || reward.AvailableMicrocredits != 600 || reward.ReservedMicrocredits != 0 {
		t.Fatalf("refund %+v %v", reward, err)
	}
	if err := r.ReserveBillingOrder(fundingOrder("two", 1300)); err != nil {
		t.Fatal(err)
	}
	if err := r.SettleBillingOrder("two", "provider"); err != nil {
		t.Fatal(err)
	}
	account, gift = fundingState(t, r, db)
	if err := db.First(&reward).Error; err != nil || reward.ConsumedMicrocredits != 600 || gift.ConsumedMicrocredits != 600 || account.AvailableMicrocredits != 900 {
		t.Fatalf("mixed settlement %+v %+v %+v %v", account, gift, reward, err)
	}
	history, _, e := r.WalletHistory("u", "consume", 10, 0)
	if e != nil || len(history) != 1 || history[0].CreditsMicrocredits != 100 || history[0].GiftMicrocredits != 600 || history[0].RewardMicrocredits != 600 {
		t.Fatal(history, e)
	}
	var l model.CreditLedgerEntry
	if err := db.Where("billing_order_id=? AND type=?", "two", model.CreditLedgerConsume).Take(&l).Error; err != nil || l.AmountMicrocredits != -100 {
		t.Fatal(l, err)
	}
}

func TestRewardMonthlyPaidOnlyAndHighestTier(t *testing.T) {
	for _, driver := range []string{"sqlite", "postgres"} {
		t.Run(driver, func(t *testing.T) { testRewardMonth(t, driver) })
	}
}
func testRewardMonth(t *testing.T, driver string) {
	db := newBillingTerminalDB(t, driver)
	if err := db.AutoMigrate(&model.RewardPolicy{}, &model.CreditGrant{}); err != nil {
		t.Fatal(err)
	}
	r := New(db)
	const c = rewardScale
	start := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	end := start.AddDate(0, 1, 0)
	save := func(row any) {
		t.Helper()
		if err := db.Create(row).Error; err != nil {
			t.Fatal(err)
		}
	}
	save(&model.RewardPolicy{ID: "policy", Version: 1, Enabled: true, EffectiveFrom: start, Tiers: []model.RewardTier{{Threshold: 300000, Bonus: 30000}, {Threshold: 500000, Bonus: 50000}}})
	save(&model.RewardPolicy{ID: "off", Version: 2, Enabled: false, EffectiveFrom: end, Tiers: []model.RewardTier{}})
	for user, principal := range map[string]int64{"a": 300000, "b": 500000, "c": 299999} {
		save(&model.BillingOrder{ID: user, UserID: user, ChannelModelID: "m", Capability: "image", Status: model.BillingStatusSettled, ImageActualMicrocredits: 100 * c})
		entry := func(k model.CreditLedgerType, delta int64, h int, team string) {
			save(&model.CreditLedgerEntry{ID: newRepositoryID(), UserID: user, TeamID: team, BillingOrderID: user, Type: k, AmountMicrocredits: delta * c, CreatedAt: start.Add(time.Duration(h) * time.Hour).In(time.FixedZone("CST", 28800))})
		}
		entry(model.CreditLedgerPaymentTopup, 900000, -1, "")
		entry(model.CreditLedgerSignupBonus, 900000, 1, "")
		entry(model.CreditLedgerConsume, -200000, 2, "")
		entry(model.CreditLedgerPaymentTopup, principal, 3, "")
		entry(model.CreditLedgerConsume, -200000, 4, "team")
		entry(model.CreditLedgerReserve, -500000, 5, "")
		entry(model.CreditLedgerConsume, -500100, 6, "")
		entry(model.CreditLedgerRefund, 500, 7, "")
		entry(model.CreditLedgerPaymentTopup, 1000, 8, "")
		entry(model.CreditLedgerConsume, -1000, 744, "")
		progress, err := r.MonthlyRewards(user, end.Add(-time.Second))
		if err != nil || progress == nil || progress.Spent != principal*c {
			t.Fatalf("progress %+v err %v", progress, err)
		}
	}
	if driver == "postgres" {
		results := make(chan error, 8)
		for range 8 {
			go func() { results <- r.SettleMonthlyRewards(end) }()
		}
		for range 8 {
			if err := <-results; err != nil {
				t.Error(err)
			}
		}
	}
	for range 2 {
		if err := r.SettleMonthlyRewards(end); err != nil {
			t.Fatal(err)
		}
	}
	var grants []model.CreditGrant
	if err := db.Order("user_id").Find(&grants).Error; err != nil || len(grants) != 2 || grants[0].GrantedMicrocredits != 30000*c || grants[1].GrantedMicrocredits != 50000*c || !grants[0].PeriodEnd.Equal(end.AddDate(0, 1, 0)) || grants[1].Kind != model.RewardMonthly {
		t.Fatalf("grants %+v %v", grants, err)
	}
	if p, err := r.MonthlyRewards("a", end.Add(time.Hour)); p != nil || err != nil {
		t.Fatal(p, err)
	}
}
