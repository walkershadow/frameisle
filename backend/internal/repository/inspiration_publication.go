package repository

import (
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"yingce/backend/internal/model"
)

func (r *Repository) HallList(admin bool) ([]model.InspirationPublication, error) {
	var rows []model.InspirationPublication
	q := r.db.Where("edition <> ?", "")
	if !admin {
		q = q.Where("visible = ?", true)
	}
	err := q.Order("rank desc, updated_at desc, id").Find(&rows).Error
	return rows, err
}
func (r *Repository) HallItem(id string) (*model.InspirationPublication, error) {
	var v model.InspirationPublication
	err := r.db.First(&v, "id = ?", id).Error
	return &v, err
}
func (r *Repository) HallUpdate(id, edition string, fields map[string]any) error {
	res := r.db.Model(&model.InspirationPublication{}).Where("id = ? AND edition = ? AND edition <> ''", id, edition).Updates(fields)
	if res.Error != nil {
		return res.Error
	}
	if res.RowsAffected != 1 {
		return gorm.ErrRecordNotFound
	}
	return nil
}
func (r *Repository) HallLast(owner, id string) (*model.OfficialAssetRecommendation, error) {
	var row model.OfficialAssetRecommendation
	err := r.db.Where("asset_id = ? AND submitter_id = ? AND id LIKE 'ins%'", id, owner).Order("created_at desc").First(&row).Error
	return &row, err
}
func (r *Repository) HallSubmit(row *model.OfficialAssetRecommendation, entry model.InspirationPublication) error {
	return r.db.Transaction(func(tx *gorm.DB) error {
		draft := model.InspirationPublication{ID: entry.ID, Owner: entry.Owner}
		if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&draft).Error; err != nil {
			return err
		}
		var current model.InspirationPublication
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&current, "id = ? AND owner = ?", entry.ID, entry.Owner).Error; err != nil {
			return err
		}
		prev, err := New(tx).HallLast(entry.Owner, entry.ID)
		if err != nil && err != gorm.ErrRecordNotFound {
			return err
		}
		if err == nil && prev.Status == model.OfficialAssetRecommendationPending {
			return gorm.ErrDuplicatedKey
		}
		if err == nil && prev.Status == model.OfficialAssetRecommendationChangesRequested {
			row.ID = prev.ID
			if err := tx.Save(row).Error; err != nil {
				return err
			}
		} else if err := tx.Create(row).Error; err != nil {
			return err
		}
		if row.Status == model.OfficialAssetRecommendationApproved {
			entry.Rank = current.Rank
			entry.Edition = row.ID
			return tx.Save(&entry).Error
		}
		return nil
	})
}
func (r *Repository) HallReview(row *model.OfficialAssetRecommendation, fields map[string]any, entry *model.InspirationPublication) error {
	return r.db.Transaction(func(tx *gorm.DB) error {
		res := tx.Model(row).Where("status = ? AND updated_at = ?", model.OfficialAssetRecommendationPending, row.UpdatedAt).Updates(fields)
		if res.Error != nil {
			return res.Error
		}
		if res.RowsAffected != 1 {
			return gorm.ErrRecordNotFound
		}
		if entry != nil {
			result := tx.Model(entry).Where("owner = ?", row.SubmitterID).Select("Kind", "Title", "Description", "Tags", "Author", "SnapshotJSON", "Edition", "Visible", "UpdatedAt").Updates(entry)
			if result.Error != nil {
				return result.Error
			}
			if result.RowsAffected != 1 {
				return gorm.ErrRecordNotFound
			}
		}
		return nil
	})
}
