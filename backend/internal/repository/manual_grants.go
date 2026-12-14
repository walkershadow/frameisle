package repository

import (
	"errors"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"yingce/backend/internal/model"
)

var ErrManualGrantConflict = errors.New("restricted grant idempotency key reused with different input")

// Grant and audit commit atomically under the same account lock used for spending.
func (r *Repository) CreateManualCreditGrant(grant *model.CreditGrant, audit *model.AdminAuditEvent) (*model.CreditGrant, error) {
	var out model.CreditGrant
	err := r.db.Transaction(func(tx *gorm.DB) error {
		account := model.CreditAccount{UserID: grant.UserID}
		if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&account).Error; err != nil {
			return err
		}
		if err := lockFundingAccount(tx, model.BillingOrder{UserID: grant.UserID, BillingAccountID: model.PersonalCreditAccountID(grant.UserID)}); err != nil {
			return err
		}
		result := tx.Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "id"}}, DoNothing: true}).Create(grant)
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected == 0 {
			if err := tx.First(&out, "id = ?", grant.ID).Error; err != nil {
				return err
			}
			if out.UserID != grant.UserID || out.Kind != "manual" || out.CreatedBy != grant.CreatedBy || out.GrantedMicrocredits != grant.GrantedMicrocredits || out.ScopeSnapshot != grant.ScopeSnapshot || !out.PeriodEnd.Equal(grant.PeriodEnd) || out.Note != grant.Note {
				return ErrManualGrantConflict
			}
			return nil
		}
		if err := tx.Create(audit).Error; err != nil {
			return err
		}
		out = *grant
		return nil
	})
	return &out, err
}

func (r *Repository) UserManualCreditGrants(userID string) ([]model.CreditGrant, error) {
	rows := []model.CreditGrant{}
	err := r.db.Where("user_id = ? AND kind = ?", userID, "manual").Order("created_at DESC").Limit(200).Find(&rows).Error
	return rows, err
}
