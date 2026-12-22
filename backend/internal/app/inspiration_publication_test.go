package app

import (
	"context"
	"encoding/json"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	"strings"
	"testing"
	"time"
	"yingce/backend/internal/model"
	"yingce/backend/internal/repository"
)

func hallService(t *testing.T) (*Service, *gorm.DB) {
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	if err = db.AutoMigrate(&model.Asset{}, &model.CanvasProject{}, &model.InspirationPublication{}, &model.OfficialAssetRecommendation{}, &model.OfficialAsset{}, &model.Resource{}, &model.AssetVersion{}, &model.AssetRepresentation{}); err != nil {
		t.Fatal(err)
	}
	return &Service{repo: repository.New(db), dataDir: t.TempDir()}, db
}
func TestHallFlow(t *testing.T) {
	s, db := hallService(t)
	admin := &model.User{ID: "admin", Role: model.UserRoleAdmin}
	u := &model.User{ID: "creator", Role: model.UserRoleUser}
	c := model.CanvasProject{ID: "project", UserID: u.ID, Title: "Test", PayloadJSON: `{"chatSessions":["private"],"nodes":[{"id":"secret1","type":"text","metadata":{"content":"draft","key":"private"}},{"id":"secret2","type":"image","metadata":{"generationSpec":{"prompt":"new","provider":"private"}}}],"connections":[{"fromNodeId":"secret1","toNodeId":"secret2"}]}`}
	if err := db.Create(&c).Error; err != nil {
		t.Fatal(err)
	}
	input := HallInput{ID: c.ID, Source: "canvas"}
	if _, err := s.PreviewHall(admin, input); err == nil {
		t.Fatal("cross owner preview")
	}
	preview, err := s.PreviewHall(u, input)
	if err != nil {
		t.Fatal(err)
	}
	raw, _ := json.Marshal(preview)
	if strings.Contains(string(raw), "private") || strings.Contains(string(raw), "secret") || preview.Connections[0].From != "n0" {
		t.Fatal("snapshot leaks")
	}
	input.Digest = preview.Digest
	if _, err = s.SubmitHall(u, input); err == nil {
		t.Fatal("missing consent")
	}
	input.ConsentVersion = officialRecommendationConsentVersion
	input.Title = "changed"
	if _, err = s.SubmitHall(u, input); err == nil {
		t.Fatal("stale preview")
	}
	input.Title = ""
	row, err := s.SubmitHall(u, input)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.SubmitHall(u, input); err == nil {
		t.Fatal("duplicate")
	}
	if list, err := s.ListHall(nil); err != nil || len(list) != 0 {
		t.Fatal("visible pending")
	}
	if _, err = s.ReviewOfficialAssetRecommendation(u, row.ID, "approve", "", nil); err == nil {
		t.Fatal("self approved")
	}
	version := func(v *model.OfficialAssetRecommendation) *OfficialAssetRecommendationReviewMetadata {
		return &OfficialAssetRecommendationReviewMetadata{ExpectedUpdatedAt: v.UpdatedAt.Format(time.RFC3339Nano)}
	}
	if _, err = s.ReviewOfficialAssetRecommendation(admin, row.ID, "changes_requested", "revise", version(row)); err != nil {
		t.Fatal(err)
	}
	re, err := s.SubmitHall(u, input)
	if err != nil || re.ID != row.ID {
		t.Fatal(err)
	}
	if _, err = s.ReviewOfficialAssetRecommendation(admin, row.ID, "approve", "", version(row)); err == nil {
		t.Fatal("stale review accepted")
	}
	if _, err = s.ReviewOfficialAssetRecommendation(admin, row.ID, "approve", "", version(re)); err != nil {
		t.Fatal(err)
	}
	if _, err = s.ReviewOfficialAssetRecommendation(admin, row.ID, "approve", "", nil); err == nil {
		t.Fatal("double approval")
	}
	list, err := s.ListHall(nil)
	if err != nil || len(list) != 1 {
		t.Fatal("approval", err)
	}
	if err = db.Model(&c).Update("title", "new title").Error; err != nil {
		t.Fatal(err)
	}
	preview, err = s.PreviewHall(u, input)
	if err != nil {
		t.Fatal(err)
	}
	input.Digest = preview.Digest
	revision, err := s.SubmitHall(u, input)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.ReviewOfficialAssetRecommendation(admin, revision.ID, "reject", "redo", version(revision)); err != nil {
		t.Fatal(err)
	}
	item, err := s.CopyHall(context.Background(), admin, row.AssetID, row.ID)
	if err != nil || item.Title != "Test" || len(item.Nodes) != 2 {
		t.Fatal("lost prior revision", err)
	}
	edit := HallEdit{Edition: row.ID, Title: "offline"}
	if s.EditHall(u, row.AssetID, edit) == nil {
		t.Fatal("non-admin edited")
	}
	if err = s.EditHall(admin, row.AssetID, edit); err != nil {
		t.Fatal(err)
	}
	if _, err = s.CopyHall(context.Background(), u, row.AssetID, row.ID); err == nil {
		t.Fatal("offline copy")
	}
}
func TestHallSanitizeBindings(t *testing.T) {
	var snap hallSnapshot
	raw := `{"nodes":[{"id":"private-image","type":"image","metadata":{"storageKey":"resource:secret"}},{"id":"private-video","type":"video","metadata":{"generationSpec":{"prompt":"@[node:private-image]","referenceBindings":[{"nodeId":"private-image","role":"first-frame"}],"options":{"durationSeconds":5,"apiKey":"secret"}}}}]}`
	if err := cleanHallGraph(raw, &snap, true); err != nil {
		t.Fatal(err)
	}
	data, _ := json.Marshal(snap)
	if len(snap.Media) != 0 || strings.Contains(string(data), "private") || strings.Contains(string(data), "secret") || snap.Nodes[1].Metadata["prompt"] != "@[node:n0]" || snap.Nodes[1].Bindings[0].Role != "first-frame" {
		t.Fatal(string(data))
	}
}
func TestHallAdminAndAssets(t *testing.T) {
	s, db := hallService(t)
	u := &model.User{ID: "admin", Role: model.UserRoleAdmin}
	for _, kind := range []string{"image", "video", "text"} {
		a := model.Asset{ID: kind, Kind: kind, UserID: u.ID, Title: kind, PayloadJSON: `{"data":{"content":"write a story","storageKey":"resource:media_` + kind + `"}}`}
		if err := db.Create(&a).Error; err != nil {
			t.Fatal(err)
		}
		in := HallInput{ID: a.ID, Source: "asset", ConsentVersion: officialRecommendationConsentVersion}
		if kind != "text" {
			in.Prompt = "test"
			mime := map[string]string{"image": "image/png", "video": "video/mp4"}[kind]
			res := model.Resource{ID: "media_" + kind, UserID: "other", Kind: kind, MimeType: mime, Status: model.ResourceStatusReady}
			if err := db.Create(&res).Error; err != nil {
				t.Fatal(err)
			}
			if _, err := s.PreviewHall(u, in); err == nil {
				t.Fatal("foreign media accepted")
			}
			if err := db.Model(&res).Update("user_id", u.ID).Error; err != nil {
				t.Fatal(err)
			}
		}
		p, err := s.PreviewHall(u, in)
		if err != nil {
			t.Fatal(err)
		}
		in.Digest = p.Digest
		row, err := s.SubmitHall(u, in)
		if err != nil || row.Status != "approved" {
			t.Fatal(err)
		}
	}
	list, err := s.ListHall(nil)
	if err != nil || len(list) != 3 {
		t.Fatal(err)
	}
	ids, err := s.repo.OfficialRecommendationResourceIDs()
	if err != nil || len(ids) != 2 {
		t.Fatal(err, ids)
	}
	data, _ := json.Marshal(list)
	if strings.Contains(string(data), "media_") || strings.Contains(string(data), "submitterId") {
		t.Fatal("public resource identity leak")
	}
}
