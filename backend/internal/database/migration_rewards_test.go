package database

import (
	"testing"
	"yingce/backend/internal/model"
)

func TestRewardMigrationCreatesMissingPaymentTables(t *testing.T) {
	db, err := Open(Config{Driver: "sqlite", DataDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	for _, m := range schemaMigrations {
		if m.version == 123 {
			if err := m.apply(db); err != nil {
				t.Fatal(err)
			}
		}
	}
	for _, table := range []any{&model.TopupProduct{}, &model.PaymentOrder{}} {
		if !db.Migrator().HasColumn(table, "RewardDays") || !db.Migrator().HasColumn(table, "RewardMicrocredits") {
			t.Fatal("missing reward columns")
		}
	}
}

func TestRewardMigrationPreservesBalancesAndOrders(t *testing.T) {
	db, err := Open(Config{Driver: "sqlite", DSN: "file:rewards-v123?mode=memory&cache=shared"})
	if err != nil {
		t.Fatal(err)
	}
	for _, stmt := range []string{
		"CREATE TABLE topup_products (id TEXT PRIMARY KEY,credits_microcredits INTEGER)",
		"CREATE TABLE payment_orders (id TEXT PRIMARY KEY,credits_microcredits INTEGER)",
		"CREATE TABLE credit_accounts (user_id TEXT PRIMARY KEY,available_microcredits INTEGER)",
		"INSERT INTO topup_products VALUES ('p',110000000000)",
		"INSERT INTO payment_orders VALUES ('o',110000000000)",
		"INSERT INTO credit_accounts VALUES ('u',123456789)",
	} {
		if err := db.Exec(stmt).Error; err != nil {
			t.Fatal(err)
		}
	}
	for _, m := range schemaMigrations {
		if m.version == 123 {
			for range 2 {
				if err := m.apply(db); err != nil {
					t.Fatal(err)
				}
			}
		}
	}
	for _, table := range []string{"topup_products", "payment_orders"} {
		var n int64
		if err := db.Table(table).Where("credits_microcredits=110000000000 AND reward_days=0 AND reward_microcredits=0").Count(&n).Error; err != nil || n != 1 {
			t.Fatal(table, n, err)
		}
	}
	var a model.CreditAccount
	if err := db.Take(&a).Error; err != nil || a.AvailableMicrocredits != 123456789 || !db.Migrator().HasTable(&model.RewardPolicy{}) {
		t.Fatal(a, err)
	}
}
