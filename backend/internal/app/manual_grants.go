package app

import (
	"context"
	"encoding/json"
	"errors"
	"github.com/google/uuid"
	"sort"
	"strings"
	"time"
	"unicode/utf8"
	"yingce/backend/internal/kernel"
	"yingce/backend/internal/model"
	"yingce/backend/internal/repository"
)

type ManualGrantRequest struct {
	ID                 string    `json:"id"`
	AmountMicrocredits int64     `json:"amountMicrocredits"`
	ModelIDs           []string  `json:"modelIds"`
	ExpiresAt          time.Time `json:"expiresAt"`
	Note               string    `json:"note"`
}
type ManualGrantView struct {
	model.CreditGrant
	Scope model.CreditGrantScope `json:"scope"`
}

func manualGrantView(grant model.CreditGrant) (ManualGrantView, error) {
	out := ManualGrantView{CreditGrant: grant}
	err := json.Unmarshal([]byte(grant.ScopeSnapshot), &out.Scope)
	if !time.Now().UTC().Before(grant.PeriodEnd) {
		out.ExpiredMicrocredits += out.AvailableMicrocredits
		out.AvailableMicrocredits = 0
	}
	return out, err
}
func (s *Service) AdminUserRestrictedGrants(ctx context.Context, actor *model.User, userID string) ([]ManualGrantView, error) {
	if err := s.RequireAdmin(actor); err != nil {
		return nil, err
	}
	if _, err := s.repo.WithContext(ctx).User(userID); err != nil {
		return nil, err
	}
	rows, err := s.repo.WithContext(ctx).UserManualCreditGrants(userID)
	if err != nil {
		return nil, err
	}
	out := make([]ManualGrantView, 0, len(rows))
	for _, row := range rows {
		view, err := manualGrantView(row)
		if err != nil {
			return nil, err
		}
		out = append(out, view)
	}
	return out, nil
}
func (s *Service) GrantUserRestrictedCredits(ctx context.Context, actor *model.User, userID string, req ManualGrantRequest) (*ManualGrantView, error) {
	if err := s.RequireAdmin(actor); err != nil {
		return nil, err
	}
	if actor.ID == "" || actor.Status != model.UserStatusActive {
		return nil, Unauthorized("管理员账号不可用")
	}
	id, err := uuid.Parse(req.ID)
	if err != nil {
		return nil, BadAuthRequest("赠送请求 ID 无效")
	}
	now := time.Now().UTC()
	req.ExpiresAt = req.ExpiresAt.UTC().Truncate(time.Microsecond)
	if req.AmountMicrocredits <= 0 || req.AmountMicrocredits > 100_000*CreditScale || len(req.ModelIDs) == 0 || len(req.ModelIDs) > 200 || !req.ExpiresAt.After(now) || utf8.RuneCountInString(req.Note) > 300 {
		return nil, BadAuthRequest("填写 0–100000 范围内的正数积分、至少一个模型及未来的到期时间；备注最多 300 字")
	}
	user, err := s.repo.WithContext(ctx).User(userID)
	if err != nil {
		return nil, err
	}
	if user.Status != model.UserStatusActive {
		return nil, BadAuthRequest("只能给正常状态的用户赠送额度")
	}
	access, err := s.userGroupAccessForUser(user)
	if err != nil {
		return nil, err
	}
	ids := append([]string(nil), req.ModelIDs...)
	sort.Strings(ids)
	for i, modelID := range ids {
		if modelID == "" || (i > 0 && ids[i-1] == modelID) {
			return nil, BadAuthRequest("模型不能为空或重复")
		}
		item, err := s.repo.WithContext(ctx).ChannelModel(modelID)
		if err != nil {
			return nil, err
		}
		channel, err := s.repo.WithContext(ctx).SystemChannel(item.ChannelID)
		if err != nil {
			return nil, err
		}
		if !item.Enabled || !channel.Enabled || !access.allowsChannel(channel.ID) {
			return nil, BadAuthRequest("所选模型未启用或对该用户不可见")
		}
	}
	scope := model.CreditGrantScope{Capabilities: []string{}, ModelIDs: ids}
	raw, err := json.Marshal(scope)
	if err != nil {
		return nil, err
	}
	grant := model.CreditGrant{ID: id.String(), UserID: user.ID, Kind: "manual", BusinessDay: now.Format("2006-01-02"), PolicyID: "manual", PeriodStart: now, PeriodEnd: req.ExpiresAt.UTC(), ScopeSnapshot: string(raw), GrantedMicrocredits: req.AmountMicrocredits, AvailableMicrocredits: req.AmountMicrocredits, CreatedBy: actor.ID, Note: strings.TrimSpace(req.Note), CreatedAt: now, UpdatedAt: now}
	metadata, err := json.Marshal(map[string]any{"grantId": grant.ID, "amountMicrocredits": grant.GrantedMicrocredits, "scope": scope, "expiresAt": grant.PeriodEnd, "note": grant.Note})
	if err != nil {
		return nil, err
	}
	audit := model.AdminAuditEvent{ID: kernel.NewID(), ActorUserID: actor.ID, Action: "user.restricted_grant", TargetType: "user", TargetID: user.ID, Summary: "赠送指定模型受限积分", MetadataJSON: string(metadata), CreatedAt: now}
	saved, err := s.repo.WithContext(ctx).CreateManualCreditGrant(&grant, &audit)
	if errors.Is(err, repository.ErrManualGrantConflict) {
		return nil, kernel.NewAppError(409, "该请求已用于其他赠送参数，请重新核对")
	}
	if err != nil {
		return nil, err
	}
	view, err := manualGrantView(*saved)
	return &view, err
}
