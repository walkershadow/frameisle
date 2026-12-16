package repository

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"time"
	"yingce/backend/internal/model"
)

const rewardScale int64 = 1_000_000

var ErrRewardVersion = errors.New("reward policy version changed")

func createReward(tx *gorm.DB, user, kind, source string, version int64, start, end time.Time, amount int64) error {
	if user == "" || source == "" || amount <= 0 || !end.After(start) {
		return errFundingInconsistent
	}
	g := model.CreditGrant{ID: newRepositoryID(), UserID: user, Kind: kind, BusinessDay: start.Format("2006-01-02"), PolicyID: source, PolicyVersion: version, PeriodStart: start, PeriodEnd: end, GrantedMicrocredits: amount, AvailableMicrocredits: amount, ScopeSnapshot: `{"capabilities":["text","image","video","audio"],"modelIds":[]}`}
	if kind == model.RewardMonthly {
		// Stable primary key makes retries across workers safe even after the grant is spent.
		key := sha256.Sum256([]byte(kind + ":" + user + ":" + g.BusinessDay))
		g.ID = hex.EncodeToString(key[:16])
		return tx.Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "id"}}, DoNothing: true}).Create(&g).Error
	}
	return tx.Create(&g).Error
}

func (r *Repository) RewardPolicyBefore(end time.Time) (model.RewardPolicy, error) {
	var p model.RewardPolicy
	q := r.db.Order("version DESC")
	if !end.IsZero() {
		q = q.Where("effective_from < ?", end.UTC())
	}
	result := q.Limit(1).Find(&p)
	if result.Error == nil && result.RowsAffected == 0 {
		return model.RewardPolicy{Tiers: []model.RewardTier{{Threshold: 300000, Bonus: 30000}, {Threshold: 500000, Bonus: 50000}}}, nil
	}
	return p, result.Error
}
func (r *Repository) SaveRewardPolicy(p *model.RewardPolicy, audit *model.AdminAuditEvent) error {
	return r.db.Transaction(func(tx *gorm.DB) error {
		var latest int64
		if err := tx.Model(&model.RewardPolicy{}).Select("COALESCE(MAX(version),0)").Scan(&latest).Error; err != nil {
			return err
		}
		if p.Version != latest+1 {
			return ErrRewardVersion
		}
		result := tx.Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "version"}}, DoNothing: true}).Create(p)
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return ErrRewardVersion
		}
		return tx.Create(audit).Error
	})
}

func RewardMonth(now time.Time) time.Time {
	u := now.UTC()
	return time.Date(u.Year(), u.Month(), 1, 0, 0, 0, 0, time.UTC)
}

// Attribute ordinary debits to online principal first. Replay from activation so a
// later deposit cannot qualify an earlier gift spend, or fund two months twice.
func (r *Repository) paidSpend(user string, start, end time.Time) (map[string]int64, error) {
	out := map[string]int64{}
	var first model.RewardPolicy
	if err := r.db.Where("enabled = ?", true).Order("version").Take(&first).Error; err != nil {
		return nil, err
	}
	q := r.db.Table("credit_ledger_entries l").Joins("LEFT JOIN billing_orders b ON b.id=l.billing_order_id AND b.user_id=l.user_id").
		Select(`l.user_id,l.created_at,l.type,l.amount_microcredits,COALESCE(b.channel_model_id,''),COALESCE(b.capability,''),COALESCE(b.scene,''),COALESCE(b.status,''),COALESCE(b.funding_version,0),COALESCE(b.image_actual_microcredits,0),COALESCE(b.video_actual_microcredits,0)`).
		Where("l.type IN ? AND COALESCE(l.team_id,'')='' AND l.user_id<>''", []model.CreditLedgerType{model.CreditLedgerPaymentTopup, model.CreditLedgerConsume, model.CreditLedgerAdminAdjust})
	if user != "" {
		q = q.Where("l.user_id=?", user)
	}
	// SQLite stores mixed timezone offsets as text.
	if r.db.Dialector.Name() == "sqlite" {
		q = q.Where("l.created_at >= ? AND l.created_at < ?", first.EffectiveFrom.Add(-24*time.Hour), end.Add(24*time.Hour)).Order("l.user_id,julianday(l.created_at),l.created_at,l.id")
	} else {
		q = q.Where("l.created_at >= ? AND l.created_at < ?", first.EffectiveFrom, end).Order("l.user_id,l.created_at,l.id")
	}
	rows, err := q.Rows()
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var last string
	var paid int64
	for rows.Next() {
		var id, channel, capability, scene string
		var status model.BillingStatus
		var kind model.CreditLedgerType
		var at time.Time
		var delta, image, video int64
		var funding int
		if err := rows.Scan(&id, &at, &kind, &delta, &channel, &capability, &scene, &status, &funding, &image, &video); err != nil {
			return nil, err
		}
		if at.Before(first.EffectiveFrom) || !at.Before(end) {
			continue
		}
		if last != id {
			last = id
			paid = 0
		}
		if kind == model.CreditLedgerPaymentTopup {
			if delta <= 0 || paid > 1<<63-1-delta {
				return nil, errFundingInconsistent
			}
			paid += delta
			continue
		}
		if delta >= 0 {
			continue
		}
		// Mixed-grant settlements already write just the ordinary portion.
		if funding == 0 {
			delta += image + video
		}
		used := min(paid, max(int64(0), -delta))
		paid -= used
		if used > 0 && !at.Before(start) && kind == model.CreditLedgerConsume && status == model.BillingStatusSettled && channel != "" && scene != "ecommerce_agent" && (capability == "text" || capability == "image" || capability == "video" || capability == "audio") {
			if out[id] > 1<<63-1-used {
				return nil, errFundingInconsistent
			}
			out[id] += used
		}
	}
	return out, rows.Err()
}

func (r *Repository) MonthlyRewards(user string, now time.Time) (*model.RewardProgress, error) {
	if user == "" {
		return nil, errFundingInconsistent
	}
	start := RewardMonth(now)
	p, err := r.RewardPolicyBefore(now)
	if err != nil || !p.Enabled {
		return nil, err
	}
	spent, err := r.paidSpend(user, start, now.UTC())
	if err != nil {
		return nil, err
	}
	return &model.RewardProgress{Tiers: p.Tiers, Spent: spent[user], StartsAt: maxRewardStart(start, p.EffectiveFrom), EndsAt: start.AddDate(0, 1, 0)}, nil
}
func maxRewardStart(start, effective time.Time) time.Time {
	if effective.After(start) {
		return effective
	}
	return start
}

func (r *Repository) SettleMonthlyRewards(now time.Time) error {
	end := RewardMonth(now)
	p, err := r.RewardPolicyBefore(end)
	if err != nil || !p.Enabled {
		return err
	}
	spent, err := r.paidSpend("", end.AddDate(0, -1, 0), end)
	if err != nil {
		return err
	}
	var failures error
	for user, amount := range spent {
		var bonus int64
		for _, tier := range p.Tiers {
			if amount/rewardScale >= tier.Threshold {
				bonus = tier.Bonus
			}
		}
		if bonus > 0 {
			if err := createReward(r.db, user, model.RewardMonthly, p.ID, p.Version, end, end.AddDate(0, 1, 0), bonus*rewardScale); err != nil {
				failures = errors.Join(failures, err)
			}
		}
	}
	return failures
}
