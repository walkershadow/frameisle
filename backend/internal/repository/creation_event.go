package repository

import (
	"gorm.io/gorm/clause"
	"time"
	"yingce/backend/internal/model"
)

func (r *Repository) InsertCreationEvent(event *model.CreationEvent) error {
	return r.db.Clauses(clause.OnConflict{DoNothing: true}).Create(event).Error
}
func (r *Repository) CreationEvents(userID string, before time.Time) ([]model.CreationEvent, error) {
	rows := []model.CreationEvent{}
	query := r.db.Where("user_id = ?", userID)
	if !before.IsZero() {
		query = query.Where("created_at < ?", before)
	}
	err := query.Order("created_at DESC").Limit(200).Find(&rows).Error
	return rows, err
}
func (r *Repository) DeleteCreationEventsBefore(cutoff time.Time) error {
	return r.db.Where("created_at < ?", cutoff).Delete(&model.CreationEvent{}).Error
}
