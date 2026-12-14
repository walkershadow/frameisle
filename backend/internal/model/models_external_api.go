package model

import "time"

// ExternalAPIKey is a platform credential, never an upstream provider key.
type ExternalAPIKey struct {
	ID         string     `json:"id" gorm:"primaryKey;size:36"`
	UserID     string     `json:"-" gorm:"not null;size:36;index"`
	Name       string     `json:"name" gorm:"not null;size:80"`
	KeyHash    string     `json:"-" gorm:"not null;size:64;uniqueIndex"`
	Prefix     string     `json:"prefix" gorm:"not null;size:16"`
	Scopes     []string   `json:"scopes" gorm:"serializer:json;type:text;not null"`
	ExpiresAt  *time.Time `json:"expiresAt"`
	RevokedAt  *time.Time `json:"revokedAt"`
	LastUsedAt *time.Time `json:"lastUsedAt"`
	CreatedAt  time.Time  `json:"createdAt"`
	UpdatedAt  time.Time  `json:"updatedAt"`
}

// Only an immutable request receipt lives here; execution and results remain in Task.
type ExternalRequest struct {
	ID                   string    `json:"id" gorm:"primaryKey;size:36"`
	UserID               string    `json:"userId" gorm:"not null;size:36;index"`
	APIKeyID             string    `json:"apiKeyId" gorm:"not null;size:36;uniqueIndex:idx_external_request_key,priority:1"`
	Operation            string    `json:"operation" gorm:"not null;size:40;uniqueIndex:idx_external_request_key,priority:2"`
	IdempotencyKey       *string   `json:"-" gorm:"size:128;uniqueIndex:idx_external_request_key,priority:3"`
	NormalizedHash       string    `json:"-" gorm:"not null;size:64"`
	NormalizationVersion int       `json:"normalizationVersion" gorm:"not null;check:chk_external_request_version,normalization_version > 0"`
	TaskID               string    `json:"taskId" gorm:"not null;size:36;uniqueIndex"`
	BillingOrderID       *string   `json:"billingOrderId,omitempty" gorm:"size:36;uniqueIndex"`
	Source               string    `json:"source" gorm:"not null;size:16"`
	CreatedAt            time.Time `json:"createdAt"`
}

// No policy or grant is seeded or issued by migration.
type DailyGrantPolicy struct {
	ID                 string    `json:"id" gorm:"primaryKey;size:36"`
	Version            int64     `json:"version" gorm:"not null;uniqueIndex"`
	Enabled            bool      `json:"enabled" gorm:"not null;default:false"`
	Timezone           string    `json:"timezone" gorm:"size:16;not null;default:UTC;check:chk_daily_grant_timezone,timezone = 'UTC'"`
	AmountMicrocredits int64     `json:"amountMicrocredits" gorm:"not null;default:0;check:chk_daily_grant_amount,amount_microcredits >= 0"`
	Capabilities       []string  `json:"capabilities" gorm:"serializer:json;type:text"`
	ModelIDs           []string  `json:"modelIds" gorm:"serializer:json;type:text"`
	EffectiveFrom      time.Time `json:"effectiveFrom"`
	CreatedAt          time.Time `json:"createdAt"`
}

type CreditGrant struct {
	ID                    string    `json:"id" gorm:"primaryKey;size:36"`
	UserID                string    `json:"userId" gorm:"not null;size:36;uniqueIndex:idx_credit_grant_day,priority:1,where:kind = 'daily'"`
	Kind                  string    `json:"kind" gorm:"not null;size:32;uniqueIndex:idx_credit_grant_day,priority:2"`
	BusinessDay           string    `json:"businessDay" gorm:"not null;size:10;uniqueIndex:idx_credit_grant_day,priority:3"`
	PolicyID              string    `json:"policyId" gorm:"not null;size:36"`
	PolicyVersion         int64     `json:"policyVersion" gorm:"not null"`
	PeriodStart           time.Time `json:"periodStart" gorm:"not null"`
	PeriodEnd             time.Time `json:"periodEnd" gorm:"not null;index;check:chk_credit_grant_period,period_end > period_start"`
	ScopeSnapshot         string    `json:"-" gorm:"type:text;not null"`
	CreatedBy             string    `json:"createdBy,omitempty" gorm:"size:36"`
	Note                  string    `json:"note,omitempty" gorm:"size:300"`
	GrantedMicrocredits   int64     `json:"grantedMicrocredits" gorm:"not null;check:chk_grant_total,granted_microcredits >= 0 AND granted_microcredits = available_microcredits + reserved_microcredits + consumed_microcredits + expired_microcredits"`
	AvailableMicrocredits int64     `json:"availableMicrocredits" gorm:"not null;check:chk_grant_available,available_microcredits >= 0"`
	ReservedMicrocredits  int64     `json:"reservedMicrocredits" gorm:"not null;check:chk_grant_reserved,reserved_microcredits >= 0"`
	ConsumedMicrocredits  int64     `json:"consumedMicrocredits" gorm:"not null;check:chk_grant_consumed,consumed_microcredits >= 0"`
	ExpiredMicrocredits   int64     `json:"expiredMicrocredits" gorm:"not null;check:chk_grant_expired,expired_microcredits >= 0"`
	CreatedAt             time.Time `json:"createdAt"`
	UpdatedAt             time.Time `json:"updatedAt"`
}

// Empty scope denies consumption; when both lists are set they intersect.
type CreditGrantScope struct {
	Capabilities []string `json:"capabilities"`
	ModelIDs     []string `json:"modelIds"`
}

type BillingFundingAllocation struct {
	ID                   string    `json:"id" gorm:"primaryKey;size:36"`
	BillingOrderID       string    `json:"billingOrderId" gorm:"not null;size:36;uniqueIndex:idx_billing_funding_source,priority:1"`
	SourceType           string    `json:"sourceType" gorm:"not null;size:16;uniqueIndex:idx_billing_funding_source,priority:2;check:chk_funding_type,source_type IN ('account','grant')"`
	SourceID             string    `json:"sourceId" gorm:"not null;size:80;uniqueIndex:idx_billing_funding_source,priority:3"`
	ReservedMicrocredits int64     `json:"reservedMicrocredits" gorm:"not null;check:chk_funding_reserved,reserved_microcredits >= 0"`
	SettledMicrocredits  int64     `json:"settledMicrocredits" gorm:"not null;check:chk_funding_settled,settled_microcredits >= 0"`
	ReleasedMicrocredits int64     `json:"releasedMicrocredits" gorm:"not null;check:chk_funding_released,released_microcredits >= 0 AND settled_microcredits + released_microcredits <= reserved_microcredits"`
	CreatedAt            time.Time `json:"createdAt"`
	UpdatedAt            time.Time `json:"updatedAt"`
}
