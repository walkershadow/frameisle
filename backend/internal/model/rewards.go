package model

import "time"

const (
	RewardTopup   = "reward_topup"
	RewardMonthly = "reward_monthly"
)

func (g CreditGrant) IsReward() bool { return g.Kind == RewardTopup || g.Kind == RewardMonthly }

type RewardTier struct {
	Threshold int64 `json:"threshold"`
	Bonus     int64 `json:"bonus"`
}

// RewardPolicy amounts are whole credits. Versions are immutable.
type RewardPolicy struct {
	ID            string       `json:"id" gorm:"primaryKey;size:36"`
	Version       int64        `json:"version" gorm:"uniqueIndex;not null"`
	Enabled       bool         `json:"enabled"`
	Tiers         []RewardTier `json:"tiers" gorm:"serializer:json;type:text;not null"`
	EffectiveFrom time.Time    `json:"effectiveFrom" gorm:"index;not null"`
	CreatedAt     time.Time    `json:"createdAt"`
}

type RewardProgress struct {
	Tiers    []RewardTier `json:"tiers"`
	Spent    int64        `json:"spentMicrocredits,string"`
	StartsAt time.Time    `json:"startsAt"`
	EndsAt   time.Time    `json:"endsAt"`
}
