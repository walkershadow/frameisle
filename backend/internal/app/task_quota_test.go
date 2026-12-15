package app

import (
	"encoding/json"
	"errors"
	"testing"

	"yingce/backend/internal/model"
)

func TestTaskCreationInsufficientCreditsIsQuotaExceeded(t *testing.T) {
	for _, imageOnly := range []bool{false, true} {
		t.Run(map[bool]string{false: "empty", true: "restricted_pool"}[imageOnly], func(t *testing.T) {
			svc, db := newMediaRecoveryTestService(t)
			profile := DefaultModelCapabilityConfigForModel(string(model.ChannelInterfaceChatCompletion), "text-model")
			encoded, err := json.Marshal(profile)
			if err != nil {
				t.Fatal(err)
			}
			channel := model.ModelChannel{ID: newID(), Scope: model.ChannelScopeSystem, Enabled: true, Name: "System", APIFormat: "legacy"}
			cm := model.ChannelModel{ID: newID(), ChannelID: channel.ID, ModelKey: "text-model", ProviderModelKey: "provider-text", Capability: "text", Protocol: model.ChannelInterfaceChatCompletion, Enabled: true, CapabilityConfigJSON: string(encoded)}
			tier := newSelectionPriceTier(newID(), `{}`, "provider-text", "fixed_request")
			tier.ChannelModelID = cm.ID
			account := model.CreditAccount{UserID: "quota-user"}
			if imageOnly {
				account.ImageAvailableMicrocredits = 1000000
			}
			for _, item := range []any{&channel, &cm, &tier, &model.User{ID: "quota-user", Username: "quota-user", Status: model.UserStatusActive}, &account} {
				if err := db.Create(item).Error; err != nil {
					t.Fatal(err)
				}
			}
			_, err = svc.CreateTask("quota-user", CreateTaskRequest{Type: "canvas_text", Prompt: "hello", Input: map[string]any{"mode": "text", "prompt": "hello", "config": map[string]any{"channelId": channel.ID, "model": cm.ModelKey}}})
			var appErr *AppError
			if !errors.As(err, &appErr) || string(appErr.Reason) != "quota_exceeded" || appErr.Status != 403 {
				t.Fatalf("expected quota error, got %#v", err)
			}
			for _, table := range []string{"tasks", "billing_orders"} {
				var count int64
				if err := db.Table(table).Count(&count).Error; err != nil || count != 0 {
					t.Fatalf("failed admission persisted %s: %d %v", table, count, err)
				}
			}
		})
	}
}
