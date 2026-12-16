package repository

import (
	"encoding/json"
	"errors"
	"slices"
	"sort"
	"time"

	"gorm.io/gorm"
	"yingce/backend/internal/model"
)

var errFundingInconsistent = errors.New("billing funding allocation is inconsistent")

// Account -> grants is the shared lock order. The no-op write also acquires a
// SQLite writer lock before a grant snapshot is read.
func lockFundingAccount(tx *gorm.DB, order model.BillingOrder) error {
	result := billingAccountQuery(tx, order).Update("reserved_microcredits", gorm.Expr("reserved_microcredits"))
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return errFundingInconsistent
	}
	return nil
}

func expireCreditGrants(tx *gorm.DB, userID string, now time.Time) ([]model.CreditGrant, error) {
	var grants []model.CreditGrant
	if err := tx.Where("user_id = ?", userID).Find(&grants).Error; err != nil {
		return nil, err
	}
	// Compare instants in Go; SQLite textual timezone offsets do not sort by instant.
	sort.Slice(grants, func(i, j int) bool {
		if grants[i].PeriodEnd.Equal(grants[j].PeriodEnd) {
			if grants[i].IsReward() != grants[j].IsReward() {
				return !grants[i].IsReward()
			}
			return grants[i].ID < grants[j].ID
		}
		return grants[i].PeriodEnd.Before(grants[j].PeriodEnd)
	})
	for i := range grants {
		grant := &grants[i]
		if !now.Before(grant.PeriodEnd) && grant.AvailableMicrocredits > 0 {
			grant.ExpiredMicrocredits += grant.AvailableMicrocredits
			grant.AvailableMicrocredits = 0
			if err := tx.Model(grant).Updates(map[string]any{"available_microcredits": 0, "expired_microcredits": grant.ExpiredMicrocredits, "updated_at": now.UTC()}).Error; err != nil {
				return nil, err
			}
		}
	}
	return grants, nil
}

func grantMatches(grant model.CreditGrant, order model.BillingOrder, now time.Time) bool {
	if now.Before(grant.PeriodStart) || !now.Before(grant.PeriodEnd) {
		return false
	}
	var scope model.CreditGrantScope
	if json.Unmarshal([]byte(grant.ScopeSnapshot), &scope) != nil {
		return false
	}
	return (len(scope.Capabilities) > 0 || len(scope.ModelIDs) > 0) &&
		(len(scope.Capabilities) == 0 || slices.Contains(scope.Capabilities, order.Capability)) &&
		(len(scope.ModelIDs) == 0 || slices.Contains(scope.ModelIDs, order.ChannelModelID))
}

// reserveGrantFunding only handles model generation. Team balances and service
// charges have separate accounting and never consume personal grants.
func reserveGrantFunding(tx *gorm.DB, order *model.BillingOrder) (int64, error) {
	if order.TeamID != "" || order.ChannelModelID == "" || order.Scene == "ecommerce_agent" ||
		!slices.Contains([]string{"video", "image", "text", "audio"}, order.Capability) {
		return 0, nil
	}
	if err := lockFundingAccount(tx, *order); err != nil {
		return 0, err
	}
	// A wait for the account lock may cross midnight.
	now := time.Now().UTC()
	if err := issueDailyGrant(tx, order.UserID, now); err != nil {
		return 0, err
	}
	grants, err := expireCreditGrants(tx, order.UserID, now)
	if err != nil {
		return 0, err
	}
	remaining := order.AmountMicrocredits
	var allocations []model.BillingFundingAllocation
	for _, grant := range grants {
		if remaining == 0 {
			break
		}
		if !grantMatches(grant, *order, now) {
			continue
		}
		amount := min(remaining, grant.AvailableMicrocredits)
		if amount <= 0 {
			continue
		}
		updated := tx.Model(&grant).Where("available_microcredits >= ?", amount).Updates(map[string]any{
			"available_microcredits": gorm.Expr("available_microcredits - ?", amount), "reserved_microcredits": gorm.Expr("reserved_microcredits + ?", amount), "updated_at": now.UTC(),
		})
		if updated.Error != nil {
			return 0, updated.Error
		}
		if updated.RowsAffected != 1 {
			return 0, errFundingInconsistent
		}
		allocations = append(allocations, model.BillingFundingAllocation{ID: newRepositoryID(), BillingOrderID: order.ID, SourceType: "grant", SourceID: grant.ID, ReservedMicrocredits: amount})
		remaining -= amount
	}
	if len(allocations) == 0 {
		return 0, nil
	}
	order.FundingVersion = 1
	allocations = append(allocations, model.BillingFundingAllocation{ID: newRepositoryID(), BillingOrderID: order.ID, SourceType: "account", SourceID: order.BillingAccountID, ReservedMicrocredits: remaining})
	return order.AmountMicrocredits - remaining, tx.Create(&allocations).Error
}

type fundingMovement struct {
	Account                              model.CreditAccount
	Reserved, Actual, Refund, Supplement int64
	ImageActual, VideoActual             int64
}

// settleGrantFunding consumes reserved grants first, then the reserved account
// amount. Any excess actual charge uses only ordinary balance, never a new day's grant.
func settleGrantFunding(tx *gorm.DB, order model.BillingOrder, actual int64) (*fundingMovement, error) {
	if order.FundingVersion != 1 || order.TeamID != "" || actual < 0 {
		return nil, errFundingInconsistent
	}
	if err := lockFundingAccount(tx, order); err != nil {
		return nil, err
	}
	now := time.Now().UTC()
	grants, err := expireCreditGrants(tx, order.UserID, now)
	if err != nil {
		return nil, err
	}
	byID := map[string]model.CreditGrant{}
	for _, g := range grants {
		byID[g.ID] = g
	}
	var allocations []model.BillingFundingAllocation
	if err := tx.Where("billing_order_id = ?", order.ID).Find(&allocations).Error; err != nil {
		return nil, err
	}
	sort.Slice(allocations, func(i, j int) bool {
		a, b := allocations[i], allocations[j]
		if a.SourceType != b.SourceType {
			return a.SourceType == "grant"
		}
		ga, gb := byID[a.SourceID], byID[b.SourceID]
		if !ga.PeriodEnd.Equal(gb.PeriodEnd) {
			return ga.PeriodEnd.Before(gb.PeriodEnd)
		}
		if ga.IsReward() != gb.IsReward() {
			return !ga.IsReward()
		}
		return a.SourceID < b.SourceID
	})
	remaining, total := actual, int64(0)
	accountSeen := false
	movement := &fundingMovement{}
	for _, a := range allocations {
		if a.ReservedMicrocredits < 0 || a.ReservedMicrocredits > order.AmountMicrocredits-total || a.SettledMicrocredits != 0 || a.ReleasedMicrocredits != 0 {
			return nil, errFundingInconsistent
		}
		total += a.ReservedMicrocredits
		used := min(remaining, a.ReservedMicrocredits)
		released := a.ReservedMicrocredits - used
		switch a.SourceType {
		case "grant":
			g, ok := byID[a.SourceID]
			if !ok || g.ReservedMicrocredits < a.ReservedMicrocredits {
				return nil, errFundingInconsistent
			}
			available, expired := g.AvailableMicrocredits, g.ExpiredMicrocredits
			if now.Before(g.PeriodEnd) {
				available += released
			} else {
				expired += released
			}
			err = tx.Model(&g).Updates(map[string]any{"reserved_microcredits": g.ReservedMicrocredits - a.ReservedMicrocredits, "consumed_microcredits": g.ConsumedMicrocredits + used, "available_microcredits": available, "expired_microcredits": expired, "updated_at": now.UTC()}).Error
			if err != nil {
				return nil, err
			}
		case "account":
			if accountSeen || a.SourceID != order.BillingAccountID {
				return nil, errFundingInconsistent
			}
			accountSeen = true
			movement.Reserved = a.ReservedMicrocredits
			movement.Actual = remaining
			movement.Refund = released
			movement.Supplement = max(remaining-a.ReservedMicrocredits, 0)
		default:
			return nil, errFundingInconsistent
		}
		if err := tx.Model(&a).Updates(map[string]any{"settled_microcredits": used, "released_microcredits": released, "updated_at": now.UTC()}).Error; err != nil {
			return nil, err
		}
		remaining -= used
	}
	if !accountSeen || total != order.AmountMicrocredits {
		return nil, errFundingInconsistent
	}
	// The account allocation includes its reserved capability pools. Consume only
	// those original reservations; any supplement still uses ordinary balance.
	if order.ImageReservedMicrocredits < 0 || order.VideoReservedMicrocredits < 0 ||
		order.ImageReservedMicrocredits > movement.Reserved || order.VideoReservedMicrocredits > movement.Reserved-order.ImageReservedMicrocredits {
		return nil, errFundingInconsistent
	}
	held := poolAllocation{General: movement.Reserved - order.ImageReservedMicrocredits - order.VideoReservedMicrocredits, Image: order.ImageReservedMicrocredits, Video: order.VideoReservedMicrocredits}
	remainingActual := movement.Actual
	var consumed poolAllocation
	for _, pool := range billingPoolOrder(order) {
		used := min(remainingActual, held.get(pool))
		consumed.add(pool, used)
		remainingActual -= used
	}
	consumed.General += remainingActual
	refund := poolAllocation{General: max(held.General-consumed.General, 0), Image: held.Image - consumed.Image, Video: held.Video - consumed.Video}
	supplement := max(consumed.General-held.General, 0)
	account, err := applyAccountPoolDeltas(tx, order,
		poolAllocation{General: refund.General - supplement, Image: refund.Image, Video: refund.Video},
		poolAllocation{General: -held.General, Image: -held.Image, Video: -held.Video}, false, true)
	if err != nil {
		return nil, err
	}
	movement.Account = account
	movement.Reserved, movement.Actual = held.General, consumed.General
	movement.Refund, movement.Supplement = refund.General, supplement
	movement.ImageActual, movement.VideoActual = consumed.Image, consumed.Video
	return movement, nil
}

// Ordinary ledger entries retain ordinary balance semantics. Grant movements
// remain in the conserved grant counters and the order's funding allocations.
func writeFundingLedger(tx *gorm.DB, order model.BillingOrder, m *fundingMovement, refundOnly bool, note string) error {
	entry := model.CreditLedgerEntry{ID: newRepositoryID(), UserID: order.UserID, AccountID: order.BillingAccountID, BillingOrderID: order.ID, Model: order.Model, ChannelID: order.ChannelID, Scene: order.Scene, AvailableAfterMicrocredits: m.Account.AvailableMicrocredits, ReservedAfterMicrocredits: m.Account.ReservedMicrocredits, Note: note}
	if refundOnly {
		entry.Type = model.CreditLedgerRefund
		entry.AmountMicrocredits = m.Refund
		entry.AvailableDeltaMicrocredits = m.Refund
		entry.ReservedDeltaMicrocredits = -m.Reserved
		return tx.Create(&entry).Error
	}
	entry.Type = model.CreditLedgerConsume
	entry.AmountMicrocredits = -m.Actual
	entry.AvailableDeltaMicrocredits = -m.Supplement
	entry.ReservedDeltaMicrocredits = -m.Reserved
	if err := tx.Create(&entry).Error; err != nil {
		return err
	}
	if m.Refund > 0 {
		entry.ID = newRepositoryID()
		entry.Type = model.CreditLedgerRefund
		entry.AmountMicrocredits = m.Refund
		entry.AvailableDeltaMicrocredits = m.Refund
		entry.ReservedDeltaMicrocredits = 0
		return tx.Create(&entry).Error
	}
	return nil
}
