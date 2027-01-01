package app

import (
	"testing"

	"yingce/backend/internal/model"
	"yingce/backend/internal/repository"
)

func TestAdminUserAcquisition(t *testing.T) {
	svc, db, _, _ := creationTestService(t)
	admin := &model.User{ID: "admin", Role: model.UserRoleAdmin}
	id := "user"
	if _, err := svc.AdminUserDetail(&model.User{ID: id, Role: model.UserRoleUser}, id); err == nil {
		t.Fatal("non-admin read user detail")
	}
	seed := func(rows ...any) {
		t.Helper()
		for _, row := range rows {
			if err := db.Create(row).Error; err != nil {
				t.Fatal(err)
			}
		}
	}
	seed(
		&model.LoginLog{ID: "a", UserID: &id, Event: "login", Source: "registration", Method: "wechat", Result: "failed"},
		&model.LoginLog{ID: "b", UserID: &id, Event: "login", Source: "login", Method: "password", Result: "success"},
	)
	check := func(want repository.AdminUserAcquisition) {
		t.Helper()
		detail, err := svc.AdminUserDetail(admin, id)
		if err != nil {
			t.Fatal(err)
		}
		if detail.Acquisition != want {
			t.Fatalf("got %+v, want %+v", detail.Acquisition, want)
		}
	}
	check(repository.AdminUserAcquisition{})
	seed(
		&model.User{ID: "inviter", Username: "alice", DisplayName: "Alice"},
		&model.ReferralBinding{InviteeUserID: id, InviterUserID: "inviter"},
		&model.LoginLog{ID: "c", UserID: &id, Event: "login", Source: "registration", Method: "google", Result: "success"},
	)
	want := repository.AdminUserAcquisition{RegistrationMethod: "google", InviterID: "inviter", InviterUsername: "alice", InviterDisplayName: "Alice"}
	check(want)
	seed(
		&model.PromotionLink{Code: "post", Name: "社区推广", Enabled: false},
		&model.PromotionVisit{ID: "first", Source: "direct", Medium: "none"},
		&model.PromotionVisit{ID: "signup", Source: "reddit", Medium: "social", LinkCode: "post", Campaign: "launch"},
		&model.PromotionAttribution{UserID: id, FirstVisitID: "first", SignupVisitID: "signup"},
	)
	want.FirstSource, want.FirstMedium = "direct", "none"
	want.SignupSource, want.SignupMedium = "reddit", "social"
	want.LinkCode, want.LinkName, want.Campaign = "post", "社区推广", "launch"
	check(want)
}
