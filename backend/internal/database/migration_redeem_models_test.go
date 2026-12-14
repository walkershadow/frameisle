package database

import (
	"testing"
	"yingce/backend/internal/model"
)

func TestRedeemModelMigrationPreservesLegacyBatch(t *testing.T) {
	db, err := Open(Config{Driver: "sqlite", DSN: "file:redeem-models-v122?mode=memory&cache=shared"})
	if err != nil {
		t.Fatal(err)
	}
	if err := db.Exec("CREATE TABLE redeem_batches (id TEXT PRIMARY KEY, allowed_capability TEXT)").Error; err != nil {
		t.Fatal(err)
	}
	db.Exec("INSERT INTO redeem_batches (id, allowed_capability) VALUES ('old', 'image')")
	for _, m := range schemaMigrations {
		if m.version == 122 {
			for range 2 {
				if err := m.apply(db); err != nil {
					t.Fatal(err)
				}
			}
		}
	}
	if !db.Migrator().HasColumn(&model.RedeemBatch{}, "AllowedModelIDs") || !db.Migrator().HasColumn(&model.RedeemBatch{}, "GrantValidityDays") {
		t.Fatal("missing scope columns")
	}
	var row struct {
		AllowedCapability string
		GrantValidityDays int
	}
	if err := db.Table("redeem_batches").Where("id = ?", "old").First(&row).Error; err != nil {
		t.Fatal(err)
	}
	if row.AllowedCapability != "image" || row.GrantValidityDays != 0 {
		t.Fatalf("legacy batch changed %+v", row)
	}
}
