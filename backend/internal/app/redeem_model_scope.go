package app

import (
	"sort"
	"strings"
	"yingce/backend/internal/model"
)

func (s *Service) validateRedeemModelScope(capability string, modelIDs []string, days int) ([]string, error) {
	if capability != model.RedeemCapabilityModels {
		if len(modelIDs) != 0 || days != 0 {
			return nil, BadAuthRequest("仅指定模型兑换码可设置模型和积分有效天数")
		}
		return nil, nil
	}
	if len(modelIDs) == 0 || len(modelIDs) > 200 || days < 1 || days > 3650 {
		return nil, BadAuthRequest("请选择 1–200 个模型，并设置 1–3650 天的积分有效期")
	}
	ids := append([]string(nil), modelIDs...)
	sort.Strings(ids)
	for i, id := range ids {
		if strings.TrimSpace(id) != id || id == "" || (i > 0 && ids[i-1] == id) {
			return nil, BadAuthRequest("模型标识无效或重复")
		}
		item, err := s.repo.ChannelModel(id)
		if err != nil {
			return nil, err
		}
		channel, err := s.repo.SystemChannel(item.ChannelID)
		if err != nil {
			return nil, err
		}
		if !item.Enabled || !channel.Enabled {
			return nil, BadAuthRequest("只能选择已启用的模型和渠道")
		}
	}
	return ids, nil
}
