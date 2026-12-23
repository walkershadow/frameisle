package repository

import (
	"time"

	"yingce/backend/internal/model"
)

type AdminGrantAmounts struct {
	Available int64 `json:"availableMicrocredits"`
	Reserved  int64 `json:"reservedMicrocredits"`
	Consumed  int64 `json:"consumedMicrocredits"`
	Expired   int64 `json:"expiredMicrocredits"`
	Pending   int64 `json:"pendingMicrocredits"`
}

type AdminCreditSummary struct {
	Gift    AdminGrantAmounts `json:"gift"`
	Rewards AdminGrantAmounts `json:"rewards"`
}

// Admin inspection projects expiry without issuing grants or mutating balances.
func (r *Repository) AdminCreditSummary(userID string, now time.Time) (*AdminCreditSummary, error) {
	var rows []struct {
		Kind string
		AdminGrantAmounts
	}
	err := r.db.Model(&model.CreditGrant{}).Where("user_id = ?", userID).
		Select(`kind,
		SUM(CASE WHEN period_start <= ? AND period_end > ? THEN available_microcredits ELSE 0 END) AS available,
		SUM(reserved_microcredits) AS reserved, SUM(consumed_microcredits) AS consumed,
		SUM(expired_microcredits + CASE WHEN period_end <= ? THEN available_microcredits ELSE 0 END) AS expired,
		SUM(CASE WHEN period_start > ? THEN available_microcredits ELSE 0 END) AS pending`, now, now, now, now).
		Group("kind").Scan(&rows).Error
	if err != nil {
		return nil, err
	}
	out := &AdminCreditSummary{}
	for _, row := range rows {
		target := &out.Gift
		if (model.CreditGrant{Kind: row.Kind}).IsReward() {
			target = &out.Rewards
		}
		target.Available += row.Available
		target.Reserved += row.Reserved
		target.Consumed += row.Consumed
		target.Expired += row.Expired
		target.Pending += row.Pending
	}
	return out, nil
}
