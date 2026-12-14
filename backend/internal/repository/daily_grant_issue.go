package repository

import (
	"encoding/json"
	"errors"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"yingce/backend/internal/model"
)

// Called under the personal account lock. The day uniqueness constraint also
// protects retries across instances; policy changes never refill today's grant.
func issueDailyGrant(tx *gorm.DB, userID string, now time.Time) error {
	var policy model.DailyGrantPolicy
	err := tx.Order("version DESC").First(&policy).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil
	}
	if err != nil {
		return err
	}
	if !policy.Enabled || now.Before(policy.EffectiveFrom) {
		return nil
	}
	if policy.Timezone != "UTC" || policy.AmountMicrocredits <= 0 || len(policy.Capabilities)+len(policy.ModelIDs) == 0 {
		return errors.New("invalid enabled daily grant policy")
	}
	var user model.User
	if err := tx.Where("id = ?", userID).First(&user).Error; err != nil {
		return err
	}
	if user.Status != model.UserStatusActive {
		return nil
	}
	scope, err := json.Marshal(model.CreditGrantScope{Capabilities: policy.Capabilities, ModelIDs: policy.ModelIDs})
	if err != nil {
		return err
	}
	day := now.UTC().Truncate(24 * time.Hour)
	grant := model.CreditGrant{ID: uuid.NewString(), UserID: userID, Kind: "daily", BusinessDay: day.Format("2006-01-02"), PolicyID: policy.ID, PolicyVersion: policy.Version, PeriodStart: day, PeriodEnd: day.Add(24 * time.Hour), ScopeSnapshot: string(scope), GrantedMicrocredits: policy.AmountMicrocredits, AvailableMicrocredits: policy.AmountMicrocredits}
	return tx.Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "user_id"}, {Name: "kind"}, {Name: "business_day"}}, TargetWhere: clause.Where{Exprs: []clause.Expression{clause.Expr{SQL: "kind = 'daily'"}}}, DoNothing: true}).Create(&grant).Error
}
