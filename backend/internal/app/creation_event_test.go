package app

import (
	"context"
	"github.com/google/uuid"
	"testing"
	"time"
	"yingce/backend/internal/model"
)

func TestCreationEventsIdentityValidationAndRetention(t *testing.T) {
	s, db := siteTrafficServiceFixture(t)
	if err := db.AutoMigrate(&model.CreationEvent{}); err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	user := &model.User{ID: "user-a", Status: model.UserStatusActive, Role: model.UserRoleUser}
	in := CreationEventInput{ID: uuid.NewString(), AttemptID: uuid.NewString(), Event: "generate_clicked", Capability: "video", ModelID: "MODEL_001"}
	if err := s.RecordCreationEvent(ctx, nil, in); err == nil {
		t.Fatal("anonymous accepted")
	}
	if err := s.RecordCreationEvent(ctx, user, in); err != nil {
		t.Fatal(err)
	}
	if err := s.RecordCreationEvent(ctx, user, in); err != nil {
		t.Fatal(err)
	}
	rows, err := s.repo.CreationEvents(user.ID, time.Time{})
	if err != nil || len(rows) != 1 || rows[0].UserID != user.ID {
		t.Fatalf("identity/idempotency: %v %v", rows, err)
	}
	if rows, err := s.repo.CreationEvents("other", time.Time{}); err != nil || len(rows) != 0 {
		t.Fatal("cross-user records")
	}
	if _, err := s.AdminCreationEvents(ctx, user, user.ID, time.Time{}); err == nil {
		t.Fatal("non-admin read")
	}
	for _, change := range []func(*CreationEventInput){func(v *CreationEventInput) { v.Reason = "prompt secret" }, func(v *CreationEventInput) { v.Event = "unknown" }, func(v *CreationEventInput) { v.ModelID = "https://private.example/key" }, func(v *CreationEventInput) { v.AttemptID = "" }} {
		invalid := in
		invalid.ID = uuid.NewString()
		change(&invalid)
		if err := s.RecordCreationEvent(ctx, user, invalid); err == nil {
			t.Fatalf("invalid accepted: %+v", invalid)
		}
	}
	if err := db.Exec("CREATE TABLE tasks (id TEXT PRIMARY KEY, user_id TEXT)").Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Exec("INSERT INTO tasks VALUES ('task-own','user-a'),('task-other','other')").Error; err != nil {
		t.Fatal(err)
	}
	accepted := in
	accepted.ID = uuid.NewString()
	accepted.Event = "submit_accepted"
	accepted.TaskID = "task-other"
	if err := s.RecordCreationEvent(ctx, user, accepted); err == nil {
		t.Fatal("accepted another user's task")
	}
	accepted.TaskID = "task-own"
	if err := s.RecordCreationEvent(ctx, user, accepted); err != nil {
		t.Fatal(err)
	}
	if err := db.Delete(&model.CreationEvent{}, "id = ?", accepted.ID).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Model(&model.CreationEvent{}).Where("id = ?", in.ID).Update("created_at", time.Now().AddDate(0, 0, -91)).Error; err != nil {
		t.Fatal(err)
	}
	if err := s.repo.DeleteCreationEventsBefore(time.Now().AddDate(0, 0, -90)); err != nil {
		t.Fatal(err)
	}
	rows, err = s.repo.CreationEvents(user.ID, time.Time{})
	if err != nil || len(rows) != 0 {
		t.Fatal("retention failed")
	}
}
