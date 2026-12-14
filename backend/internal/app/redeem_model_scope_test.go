package app

import (
	"testing"
	"yingce/backend/internal/model"
	"yingce/backend/internal/repository"
)

func TestRedeemModelScopeValidation(t *testing.T) {
	db := newBulkUserTestDB(t)
	if err := db.AutoMigrate(&model.ModelChannel{}, &model.ChannelModel{}); err != nil {
		t.Fatal(err)
	}
	svc := &Service{repo: repository.New(db)}
	db.Create(&model.ModelChannel{ID: "c", Scope: model.ChannelScopeSystem, Enabled: true})
	db.Create(&model.ChannelModel{ID: "cm", ChannelID: "c", ModelKey: "video", Capability: "video", Enabled: true})
	ids, err := svc.validateRedeemModelScope(model.RedeemCapabilityModels, []string{"cm"}, 30)
	if err != nil || len(ids) != 1 || ids[0] != "cm" {
		t.Fatalf("scope %v %v", ids, err)
	}
	for _, tc := range []struct {
		cap  string
		ids  []string
		days int
	}{{"models", nil, 30}, {"models", []string{"cm"}, 0}, {"models", []string{"cm"}, 3651}, {"models", []string{"cm", "cm"}, 30}, {"models", []string{"missing"}, 30}, {"image", []string{"cm"}, 30}} {
		if _, err := svc.validateRedeemModelScope(tc.cap, tc.ids, tc.days); err == nil {
			t.Fatalf("invalid scope accepted %+v", tc)
		}
	}
	db.Model(&model.ChannelModel{}).Where("id = ?", "cm").Update("enabled", false)
	if _, err := svc.validateRedeemModelScope("models", []string{"cm"}, 30); err == nil {
		t.Fatal("disabled model accepted")
	}
}
