package app

import (
	"testing"
	"yingce/backend/internal/model"
	"yingce/backend/internal/repository"
)

func TestTestProductValidationAndPersonalAvailability(t *testing.T) {
	req := TopupProductRequest{Name: "For test", AmountFen: 500, Currency: "USD", CreditsMicrocredits: 500_000_000, Enabled: true, SaleStrategy: model.TopupSaleStrategyTest, PeriodPurchaseLimit: 1, PeriodDays: 30}
	for _, limit := range []int{0, -1, 100001} {
		bad := req
		bad.PeriodPurchaseLimit = limit
		if _, err := topupProductFromRequest("trial", "admin", bad); err == nil {
			t.Fatalf("accepted limit %d", limit)
		}
	}
	product, err := topupProductFromRequest("trial", "admin", req)
	if err != nil || product.PeriodDays != 0 || product.PeriodPurchaseLimit != 1 {
		t.Fatalf("product: %+v %v", product, err)
	}
	db := newSQLiteTestDB(t)
	if err := db.AutoMigrate(&model.TopupProduct{}, &model.PaymentOrder{}, &model.SystemSetting{}); err != nil {
		t.Fatal(err)
	}
	if err := db.Create(product).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&model.PaymentOrder{ID: "paid", UserID: "buyer", ProductID: product.ID, IdempotencyKey: "paid", MerchantOrderNo: "paid", Status: model.PaymentOrderCredited}).Error; err != nil {
		t.Fatal(err)
	}
	svc := &Service{repo: repository.New(db)}
	for _, test := range []struct {
		user      string
		canBuy    bool
		remaining int64
	}{{"buyer", false, 0}, {"new-user", true, 1}} {
		products, err := svc.TopupProducts(&model.User{ID: test.user, Status: model.UserStatusActive})
		if err != nil || len(products) != 1 {
			t.Fatalf("products: %+v %v", products, err)
		}
		p := products[0]
		if p.CanPurchase != test.canBuy || p.PurchaseRemaining == nil || *p.PurchaseRemaining != test.remaining {
			t.Fatalf("%s: %+v", test.user, p)
		}
	}
}
