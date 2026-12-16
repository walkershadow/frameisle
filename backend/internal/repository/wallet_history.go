package repository

import (
	"time"

	"yingce/backend/internal/model"
)

// WalletHistoryEntry is a read projection: one billing order or one standalone credit entry.
type WalletHistoryEntry struct {
	FundingVersion       int                 `json:"-"`
	CreditsMicrocredits  int64               `json:"creditsMicrocredits,omitempty"`
	GiftMicrocredits     int64               `json:"giftMicrocredits,omitempty"`
	RewardMicrocredits   int64               `json:"rewardMicrocredits,omitempty"`
	ID                   string              `json:"id"`
	Type                 string              `json:"type"`
	AmountMicrocredits   int64               `json:"amountMicrocredits"`
	Model                string              `json:"model,omitempty"`
	Scene                string              `json:"scene,omitempty"`
	Note                 string              `json:"note,omitempty"`
	CreatedAt            time.Time           `json:"createdAt"`
	BillingOrderID       string              `json:"billingOrderId,omitempty"`
	BillingStatus        model.BillingStatus `json:"billingStatus,omitempty"`
	ReservedMicrocredits int64               `json:"reservedMicrocredits"`
	ChargedMicrocredits  int64               `json:"chargedMicrocredits"`
	RefundedMicrocredits int64               `json:"refundedMicrocredits"`
	PaymentProviderID    string              `json:"paymentProviderId,omitempty"`
	PaymentProviderName  string              `json:"paymentProviderName,omitempty" gorm:"-"`
}

func (r *Repository) WalletHistory(userID string, entryType string, limit int, offset int) ([]WalletHistoryEntry, int64, error) {
	ledger := r.db.Model(&model.CreditLedgerEntry{}).
		Select(`credit_ledger_entries.id, credit_ledger_entries.type, amount_microcredits, model, scene, note, credit_ledger_entries.created_at,
			'' AS billing_order_id, '' AS billing_status, 0 AS reserved_microcredits,
			0 AS funding_version, COALESCE(payment_orders.reward_microcredits,0) AS reward_microcredits, 0 AS charged_microcredits, 0 AS refunded_microcredits, COALESCE(payment_orders.provider_id, '') AS payment_provider_id`).
		Joins("LEFT JOIN payment_orders ON payment_orders.id = credit_ledger_entries.payment_order_id AND payment_orders.user_id = credit_ledger_entries.user_id").
		Where("credit_ledger_entries.account_id = ? AND billing_order_id = ? AND type <> ?", model.PersonalCreditAccountID(userID), "", model.CreditLedgerReserve)
	orders := r.db.Model(&model.BillingOrder{}).
		Select(`id, 'billing' AS type, 0 AS amount_microcredits, model, scene,
			CASE WHEN status = 'settled' THEN COALESCE((
				SELECT note FROM credit_ledger_entries
				WHERE billing_order_id = billing_orders.id AND user_id = billing_orders.user_id AND type = 'consume'
				ORDER BY created_at DESC, id DESC LIMIT 1
			), '') ELSE error END AS note,
			created_at, id AS billing_order_id, status AS billing_status,
			reserved_amount_microcredits AS reserved_microcredits,
			funding_version, 0 AS reward_microcredits, actual_amount_microcredits AS charged_microcredits,
			refunded_amount_microcredits AS refunded_microcredits, '' AS payment_provider_id`).
		Where("billing_account_id = ?", model.PersonalCreditAccountID(userID))
	switch entryType {
	case "income":
		ledger = ledger.Where("(type IN ? OR (type = ? AND amount_microcredits > 0))", []model.CreditLedgerType{
			model.CreditLedgerRedeem, model.CreditLedgerPaymentTopup, model.CreditLedgerAdminGrant,
			model.CreditLedgerAdminAdjust, model.CreditLedgerSignupBonus, model.CreditLedgerCheckinBonus, model.CreditLedgerReferral, "balance_migration",
		}, model.CreditLedgerTeamTransfer)
		orders = orders.Where("1 = 0")
	case "expenses":
		ledger = ledger.Where("(type IN ? OR (type = ? AND amount_microcredits < 0))", []model.CreditLedgerType{model.CreditLedgerConsume, model.CreditLedgerRefund}, model.CreditLedgerTeamTransfer)
	case "consume":
		ledger = ledger.Where("type = ?", model.CreditLedgerConsume)
		orders = orders.Where("status = ?", model.BillingStatusSettled)
	case "refund":
		ledger = ledger.Where("type = ?", model.CreditLedgerRefund)
		orders = orders.Where("status = ?", model.BillingStatusRefunded)
	}
	// Paginate the order projection, not raw ledger rows: a release must never land on another page.
	query := r.db.Table("(? UNION ALL ?) AS wallet_history", ledger, orders)
	var total int64
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	items := make([]WalletHistoryEntry, 0)
	err := query.Order("created_at DESC, id DESC").Limit(limit).Offset(offset).Find(&items).Error
	if err != nil {
		return nil, 0, err
	}
	byOrder := map[string]*WalletHistoryEntry{}
	var ids []string
	for i := range items {
		item := &items[i]
		switch item.Type {
		case string(model.CreditLedgerPaymentTopup):
			item.CreditsMicrocredits = item.AmountMicrocredits
		case "billing":
			if item.BillingStatus != model.BillingStatusSettled {
				continue
			}
			item.CreditsMicrocredits = item.ChargedMicrocredits
			if item.FundingVersion > 0 {
				ids = append(ids, item.ID)
				byOrder[item.ID] = item
			}
		case string(model.CreditLedgerConsume):
			item.CreditsMicrocredits = -item.AmountMicrocredits
		}
	}
	if len(ids) > 0 {
		// Only settled grant shares reduce the ordinary amount. The account can
		// also pay a supplement above the original reservation.
		var shares []struct {
			BillingOrderID, Kind string
			SettledMicrocredits  int64
		}
		err = r.db.Table("billing_funding_allocations a").Select("a.billing_order_id, g.kind, a.settled_microcredits").
			Joins("LEFT JOIN credit_grants g ON g.id=a.source_id AND g.user_id=?", userID).
			Where("a.billing_order_id IN ? AND a.source_type='grant'", ids).Scan(&shares).Error
		if err != nil {
			return nil, 0, err
		}
		seen := map[string]bool{}
		for _, share := range shares {
			item := byOrder[share.BillingOrderID]
			if item == nil || share.Kind == "" || share.SettledMicrocredits < 0 || share.SettledMicrocredits > item.CreditsMicrocredits {
				return nil, 0, errFundingInconsistent
			}
			seen[item.ID] = true
			item.CreditsMicrocredits -= share.SettledMicrocredits
			if (model.CreditGrant{Kind: share.Kind}).IsReward() {
				item.RewardMicrocredits += share.SettledMicrocredits
			} else {
				item.GiftMicrocredits += share.SettledMicrocredits
			}
		}
		if len(seen) != len(ids) {
			return nil, 0, errFundingInconsistent
		}
	}
	return items, total, nil
}
