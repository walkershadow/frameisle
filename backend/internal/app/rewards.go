package app

import (
	"encoding/json"
	"errors"
	"time"
	"yingce/backend/internal/kernel"
	"yingce/backend/internal/model"
	"yingce/backend/internal/repository"
)

func (s *Service) AdminRewardPolicy(actor *model.User) (model.RewardPolicy, error) {
	if err := s.RequireAdmin(actor); err != nil {
		return model.RewardPolicy{}, err
	}
	return s.repo.RewardPolicyBefore(time.Time{})
}
func (s *Service) UpdateRewardPolicy(actor *model.User, version int64, enabled bool, tiers []model.RewardTier) (*model.RewardPolicy, error) {
	if err := s.RequireAdmin(actor); err != nil {
		return nil, err
	}
	if version < 0 || version >= 1<<53 || len(tiers) < 1 || len(tiers) > 20 {
		return nil, BadAuthRequest("请配置 1–20 档消费返赠")
	}
	var last model.RewardTier
	for _, tier := range tiers {
		if tier.Threshold <= last.Threshold || tier.Threshold > 1_000_000_000 || tier.Bonus <= last.Bonus || tier.Bonus > tier.Threshold {
			return nil, BadAuthRequest("消费门槛和返赠积分须按正整数递增，返赠不得超过门槛，门槛最高 10 亿积分")
		}
		last = tier
	}
	now := time.Now().UTC()
	effective := now
	// Preserve the offer already shown to users until the month closes.
	active, err := s.repo.RewardPolicyBefore(now)
	if err != nil {
		return nil, err
	}
	if active.Enabled {
		effective = repository.RewardMonth(now).AddDate(0, 1, 0)
	}
	p := model.RewardPolicy{ID: kernel.NewID(), Version: version + 1, Enabled: enabled, Tiers: tiers, EffectiveFrom: effective, CreatedAt: now}
	data, err := json.Marshal(p)
	if err != nil {
		return nil, err
	}
	audit := model.AdminAuditEvent{ID: kernel.NewID(), ActorUserID: actor.ID, Action: "reward_policy.update", TargetType: "reward_policy", TargetID: p.ID, Summary: "更新月度消费返赠", MetadataJSON: string(data), CreatedAt: now}
	if err = s.repo.SaveRewardPolicy(&p, &audit); errors.Is(err, repository.ErrRewardVersion) {
		return nil, kernel.NewAppError(409, "配置已更新，请刷新后重试")
	} else if err != nil {
		return nil, err
	}
	return &p, nil
}
