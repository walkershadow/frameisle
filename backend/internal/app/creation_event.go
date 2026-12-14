package app

import (
	"context"
	"github.com/google/uuid"
	"regexp"
	"time"
	"yingce/backend/internal/model"
)

type CreationEventInput struct {
	ID         string `json:"id"`
	AttemptID  string `json:"attemptId"`
	Event      string `json:"event"`
	Capability string `json:"capability"`
	ModelID    string `json:"modelId"`
	TaskID     string `json:"taskId"`
	Reason     string `json:"reason"`
}

var creationEventIdentifier = regexp.MustCompile(`^[A-Za-z0-9_-]{0,80}$`)
var creationEventKinds = map[string]bool{"gift_shown": true, "trial_selected": true, "model_selected": true, "generate_clicked": true, "submit_accepted": true, "submit_failed": true}
var creationEventReasons = map[string]bool{"": true, "busy": true, "not_ready": true, "no_model": true, "invalid_settings": true, "references_adjusting": true, "runtime_load": true, "skill_context": true, "insufficient_credits": true, "request_failed": true, "cancelled": true, "network": true, "rate_limited": true, "model_unavailable": true, "permission_denied": true}

func (s *Service) RecordCreationEvent(ctx context.Context, actor *model.User, in CreationEventInput) error {
	if actor == nil || actor.ID == "" || actor.Status != model.UserStatusActive {
		return Unauthorized("登录账号不可用")
	}
	if _, err := uuid.Parse(in.ID); err != nil {
		return BadAuthRequest("事件 ID 无效")
	}
	if in.AttemptID != "" {
		if _, err := uuid.Parse(in.AttemptID); err != nil {
			return BadAuthRequest("尝试 ID 无效")
		}
	}
	if !creationEventKinds[in.Event] || !creationEventReasons[in.Reason] || (in.Capability != "video" && in.Capability != "image" && in.Capability != "text") || !creationEventIdentifier.MatchString(in.ModelID) || !creationEventIdentifier.MatchString(in.TaskID) || len(in.TaskID) > 36 {
		return BadAuthRequest("创作事件字段无效")
	}
	if (in.Event == "generate_clicked" || in.Event == "submit_accepted" || in.Event == "submit_failed") && in.AttemptID == "" {
		return BadAuthRequest("提交事件缺少尝试 ID")
	}
	if in.TaskID != "" {
		task, err := s.repo.WithContext(ctx).Task(in.TaskID)
		if err != nil || task.UserID != actor.ID {
			return BadAuthRequest("任务不属于当前账号")
		}
	}
	if in.Event == "submit_accepted" && in.TaskID == "" {
		return BadAuthRequest("受理事件缺少任务 ID")
	}
	return s.repo.WithContext(ctx).InsertCreationEvent(&model.CreationEvent{ID: in.ID, UserID: actor.ID, AttemptID: in.AttemptID, Event: in.Event, Capability: in.Capability, ModelID: in.ModelID, TaskID: in.TaskID, Reason: in.Reason, CreatedAt: time.Now().UTC()})
}
func (s *Service) AdminCreationEvents(ctx context.Context, actor *model.User, userID string, before time.Time) ([]model.CreationEvent, error) {
	if err := s.RequireAdmin(actor); err != nil {
		return nil, err
	}
	if userID == "" || len(userID) > 36 {
		return nil, BadAuthRequest("用户 ID 无效")
	}
	return s.repo.WithContext(ctx).CreationEvents(userID, before)
}
