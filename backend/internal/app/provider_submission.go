package app

import (
	"context"
	"time"

	"github.com/google/uuid"
	"yingce/backend/internal/model"
)

type providerSubmissionKeyContext struct{}

func withProviderSubmissionKey(ctx context.Context, attempt *model.RouteAttempt) context.Context {
	if attempt == nil {
		return ctx
	}
	// Stable for this persisted attempt across worker/process recovery; an
	// explicitly new user retry or a safely rejected route gets a new attempt.
	key := uuid.NewSHA1(uuid.NameSpaceOID, []byte(attempt.TaskID+":"+attempt.ID)).String()
	return context.WithValue(ctx, providerSubmissionKeyContext{}, key)
}

func (s *Service) createDirectTaskAttempt(task *model.Task) (*model.RouteAttempt, error) {
	if task.Attempts > 1 && task.ProviderRequestID == "" {
		return nil, routeDispatchUncertainError{"旧任务已尝试执行但缺少提交记录，为避免重复扣费已停止自动重发"}
	}
	attempt, err := s.prepareDirectTaskAttempt(task)
	if err != nil {
		return nil, err
	}
	if task.ProviderRequestID != "" {
		attempt.ProviderRequestID, attempt.DispatchState = task.ProviderRequestID, "accepted"
	}
	if err := s.repo.CreateRouteAttempt(attempt); err != nil {
		return nil, err
	}
	return attempt, nil
}

// Explicit retries persist this fresh, unsent attempt with the new reservation.
// Missing records during worker recovery still go through the conservative guard.
func (s *Service) prepareDirectTaskAttempt(task *model.Task) (*model.RouteAttempt, error) {
	id, err := s.repo.NextPrefixedID("ATTEMPT")
	if err != nil {
		return nil, err
	}
	attempt := &model.RouteAttempt{ID: id, TaskID: task.ID, RouteRun: task.RouteRun, AttemptNumber: 1, ChannelModelID: task.ChannelModelID, Status: "selected", DispatchState: "not_sent", StartedAt: time.Now()}
	attempt.ProtocolBindingJSON = task.ProtocolBindingJSON
	if task.ProtocolBindingJSON != "" {
		binding, err := decodeTaskProtocolBinding(task.ProtocolBindingJSON)
		if err != nil {
			return nil, err
		}
		attempt.ChannelID, attempt.ChannelModelID = binding.ChannelID, binding.ChannelModelID
	}
	return attempt, nil
}
