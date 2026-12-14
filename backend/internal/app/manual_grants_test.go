package app

import (
	"context"
	"github.com/google/uuid"
	"testing"
	"time"
	"yingce/backend/internal/model"
	"yingce/backend/internal/repository"
)

func TestManualGrantAdminScopeExpiryAndRepeat(t *testing.T) {
	db := newBulkUserTestDB(t)
	if err := db.AutoMigrate(&model.CreditGrant{}, &model.ModelChannel{}, &model.ChannelModel{}); err != nil {
		t.Fatal(err)
	}
	s := &Service{repo: repository.New(db)}
	if err := s.EnsureDefaultUserGroup(); err != nil {
		t.Fatal(err)
	}
	actor := &model.User{ID: "admin", Role: model.UserRoleAdmin, Status: model.UserStatusActive}
	user := &model.User{ID: "recipient", Username: "recipient", Status: model.UserStatusActive, Role: model.UserRoleUser}
	if err := db.Create(user).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&model.ModelChannel{ID: "channel", Scope: model.ChannelScopeSystem, Enabled: true}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&model.ChannelModel{ID: "cm", ChannelID: "channel", ModelKey: "video", Capability: "video", Enabled: true}).Error; err != nil {
		t.Fatal(err)
	}
	req := ManualGrantRequest{ID: uuid.NewString(), AmountMicrocredits: 50 * CreditScale, ModelIDs: []string{"cm"}, ExpiresAt: time.Now().Add(time.Hour)}
	if _, err := s.GrantUserRestrictedCredits(context.Background(), user, user.ID, req); err == nil {
		t.Fatal("non-admin granted")
	}
	for _, mutate := range []func(*ManualGrantRequest){func(r *ManualGrantRequest) { r.AmountMicrocredits = 0 }, func(r *ManualGrantRequest) { r.ModelIDs = nil }, func(r *ManualGrantRequest) { r.ModelIDs = []string{"missing"} }, func(r *ManualGrantRequest) { r.ExpiresAt = time.Now().Add(-time.Hour) }} {
		invalid := req
		mutate(&invalid)
		if _, err := s.GrantUserRestrictedCredits(context.Background(), actor, user.ID, invalid); err == nil {
			t.Fatalf("invalid accepted %+v", invalid)
		}
	}
	first, err := s.GrantUserRestrictedCredits(context.Background(), actor, user.ID, req)
	if err != nil {
		t.Fatal(err)
	}
	repeated, err := s.GrantUserRestrictedCredits(context.Background(), actor, user.ID, req)
	if err != nil || repeated.ID != first.ID {
		t.Fatalf("retry %v", err)
	}
	req.ID = uuid.NewString()
	req.AmountMicrocredits = 75 * CreditScale
	if _, err := s.GrantUserRestrictedCredits(context.Background(), actor, user.ID, req); err != nil {
		t.Fatal(err)
	}
	records, err := s.AdminUserRestrictedGrants(context.Background(), actor, user.ID)
	if err != nil || len(records) != 2 {
		t.Fatalf("records %d %v", len(records), err)
	}
	if _, err := s.AdminUserRestrictedGrants(context.Background(), user, user.ID); err == nil {
		t.Fatal("non-admin read")
	}
	if err := db.Model(&model.ChannelModel{}).Where("id = ?", "cm").Update("enabled", false).Error; err != nil {
		t.Fatal(err)
	}
	req.ID = uuid.NewString()
	if _, err := s.GrantUserRestrictedCredits(context.Background(), actor, user.ID, req); err == nil {
		t.Fatal("disabled model accepted")
	}
}
