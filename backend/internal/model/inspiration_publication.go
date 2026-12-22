package model

import "time"

// The active edition is independent from the next revision in the review queue.
type InspirationPublication struct {
	ID           string    `gorm:"primaryKey;size:36" json:"id"`
	Owner        string    `gorm:"size:36;index" json:"-"`
	Kind         string    `gorm:"size:16" json:"kind"`
	Title        string    `gorm:"size:240" json:"title"`
	Description  string    `json:"description"`
	Tags         string    `json:"tags"`
	Author       string    `json:"author"`
	Builtin      bool      `json:"builtin"`
	Visible      bool      `gorm:"index" json:"visible"`
	Rank         int       `json:"rank"`
	Edition      string    `gorm:"size:36" json:"edition"`
	SnapshotJSON string    `gorm:"type:text" json:"-"`
	UpdatedAt    time.Time `json:"updatedAt"`
}
