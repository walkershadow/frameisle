package model

import "time"

// CreationEvent is a client-reported funnel event, not an authoritative billing/task result.
type CreationEvent struct {
	ID         string    `json:"id" gorm:"primaryKey;size:36"`
	UserID     string    `json:"userId" gorm:"size:36;not null;index:idx_creation_event_user_time,priority:1"`
	AttemptID  string    `json:"attemptId" gorm:"size:36;index"`
	Event      string    `json:"event" gorm:"size:32;not null"`
	Capability string    `json:"capability" gorm:"size:16"`
	ModelID    string    `json:"modelId" gorm:"size:80"`
	TaskID     string    `json:"taskId" gorm:"size:36"`
	Reason     string    `json:"reason" gorm:"size:64"`
	CreatedAt  time.Time `json:"createdAt" gorm:"index;index:idx_creation_event_user_time,priority:2"`
}
