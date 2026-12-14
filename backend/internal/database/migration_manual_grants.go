package database

import (
	"gorm.io/gorm"
	"yingce/backend/internal/model"
)

func migrateManualRestrictedGrants(tx *gorm.DB) error {
	for _, field := range []string{"CreatedBy", "Note"} {
		if !tx.Migrator().HasColumn(&model.CreditGrant{}, field) {
			if err := tx.Migrator().AddColumn(&model.CreditGrant{}, field); err != nil {
				return err
			}
		}
	}
	if err := tx.Exec("DROP INDEX IF EXISTS idx_credit_grant_day").Error; err != nil {
		return err
	}
	return tx.Exec("CREATE UNIQUE INDEX idx_credit_grant_day ON credit_grants (user_id, kind, business_day) WHERE kind = 'daily'").Error
}
