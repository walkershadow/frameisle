package app

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"gorm.io/gorm"
	"io"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"
	"yingce/backend/internal/assets"
	"yingce/backend/internal/kernel"
	"yingce/backend/internal/model"
)

type HallInput struct {
	Parameters      map[string]any `json:"parameters"`
	ShareReferences bool           `json:"shareReferences"`
	HideParameters  bool           `json:"hideParameters"`
	Source          string         `json:"source"`
	ID              string         `json:"id"`
	Title           string         `json:"title"`
	Description     string         `json:"description"`
	Tags            string         `json:"tags"`
	Prompt          string         `json:"prompt"`
	Anonymous       bool           `json:"anonymous"`
	OmitMedia       bool           `json:"omitMedia"`
	Cover           int            `json:"cover"`
	ConsentVersion  string         `json:"consentVersion"`
	Digest          string         `json:"digest"`
}
type hallDraft struct {
	Title       string         `json:"title"`
	Description string         `json:"description"`
	Tags        string         `json:"tags"`
	Prompt      string         `json:"prompt"`
	Parameters  map[string]any `json:"parameters,omitempty"`
}
type HallEdit struct {
	Title       string `json:"title"`
	Description string `json:"description"`
	Tags        string `json:"tags"`
	Visible     bool   `json:"visible"`
	Rank        int    `json:"rank"`
	Edition     string `json:"edition"`
}
type hallMedia struct {
	ResourceID string `json:"resourceId"`
	Kind       string `json:"kind"`
}
type hallBinding struct {
	NodeID string `json:"nodeId"`
	Role   string `json:"role"`
	Order  int    `json:"order"`
}
type hallNode struct {
	ParentID string        `json:"parentId,omitempty"`
	Bindings []hallBinding `json:"bindings,omitempty"`
	ID       string        `json:"id"`
	Type     string        `json:"type"`
	Title    string        `json:"title"`
	Position struct {
		X float64 `json:"x"`
		Y float64 `json:"y"`
	} `json:"position"`
	Width    float64        `json:"width"`
	Height   float64        `json:"height"`
	Metadata map[string]any `json:"metadata"`
	Slot     int            `json:"slot"`
}
type hallEdge struct {
	From string `json:"fromNodeId"`
	To   string `json:"toNodeId"`
}
type hallSnapshot struct {
	Parameters     map[string]any `json:"parameters,omitempty"`
	Roles          []string       `json:"roles,omitempty"`
	ReferenceCount int            `json:"referenceCount,omitempty"`
	Kind           string         `json:"kind"`
	Description    string         `json:"description"`
	Tags           string         `json:"tags"`
	Author         string         `json:"author"`
	Prompt         string         `json:"prompt"`
	Cover          int            `json:"cover"`
	Nodes          []hallNode     `json:"nodes,omitempty"`
	Connections    []hallEdge     `json:"connections,omitempty"`
	Media          []hallMedia    `json:"representations,omitempty"`
}
type hallPreview struct {
	Previous   *hallDraft `json:"previous,omitempty"`
	MediaTypes []string   `json:"mediaTypes,omitempty"`
	hallSnapshot
	Title  string                                  `json:"title"`
	Digest string                                  `json:"digest"`
	Status model.OfficialAssetRecommendationStatus `json:"status,omitempty"`
	Note   string                                  `json:"note,omitempty"`
}

func hallKey(owner, source, id string) string {
	return fmt.Sprintf("hall%x", sha256.Sum256([]byte(owner+"\x00"+source+"\x00"+id)))[:36]
}
func validHallLabels(title, description, tags string) bool {
	return strings.TrimSpace(title) != "" && utf8.RuneCountInString(title) <= 160 && utf8.RuneCountInString(description) <= 1000 && utf8.RuneCountInString(tags) <= 240
}
func (s *Service) hallResource(owner string, m hallMedia) (*model.Resource, error) {
	res, err := s.repo.ResourceForUser(owner, m.ResourceID)
	if err != nil || res == nil || res.Status != model.ResourceStatusReady || res.Kind != m.Kind || !assets.InlineMediaType(res.MimeType) || !strings.HasPrefix(res.MimeType, m.Kind+"/") {
		return nil, BadAuthRequest("请确认媒体已上传且属于当前账号")
	}
	return res, nil
}

var hallMention = regexp.MustCompile(`@\[node:[^\]]+\]`)

func cleanHallGraph(raw string, snap *hallSnapshot, omit bool) error {
	// Never decode the private project directly into the public snapshot.
	var graph struct {
		Nodes []hallNode `json:"nodes"`
		Edges []hallEdge `json:"connections"`
	}
	if json.Unmarshal([]byte(raw), &graph) != nil || len(graph.Nodes) == 0 || len(graph.Nodes) > 200 || len(graph.Edges) > 600 {
		return BadAuthRequest("画布须包含 1–200 个节点，最多 600 条连线")
	}
	ids := map[string]string{}
	slots := map[string]int{}
	for i, n := range graph.Nodes {
		if n.ID == "" || ids[n.ID] != "" {
			return BadAuthRequest("画布节点编号异常")
		}
		switch n.Type {
		case "image", "video", "audio", "text", "frame", "script", "drawing":
		default:
			return BadAuthRequest("暂不支持发布此类节点：" + n.Type)
		}
		ids[n.ID] = fmt.Sprintf("n%d", i)
	}
	for _, n := range graph.Nodes {
		n.ID = ids[n.ID]
		n.ParentID = ids[n.ParentID]
		n.Bindings = nil
		n.Slot = -1
		meta := n.Metadata
		n.Metadata = map[string]any{}
		hallParameters(n.Metadata, meta)
		for _, k := range []string{"prompt", "composerContent", "generationMode", "generationType", "duration", "manualSize", "naturalWidth", "naturalHeight", "textFormat"} {
			switch v := meta[k].(type) {
			case string, float64, bool:
				n.Metadata[k] = v
			}
		}
		if spec, ok := meta["generationSpec"].(map[string]any); ok {
			if selection := hallMap(spec["modelSelection"]); selection != nil {
				delete(n.Metadata, "logicalModelId")
				if selection["kind"] == "channel" {
					delete(n.Metadata, "modelKey")
				}
				hallParameters(n.Metadata, selection)
			}
			hallParameters(n.Metadata, hallMap(spec["options"]))
			if prompt, ok := spec["prompt"].(string); ok {
				n.Metadata["prompt"] = prompt
				n.Metadata["composerContent"] = prompt
			}
			refs, _ := spec["referenceBindings"].([]any)
			for _, rawRef := range refs {
				ref, _ := rawRef.(map[string]any)
				id, _ := ref["nodeId"].(string)
				role, _ := ref["role"].(string)
				order, _ := ref["order"].(float64)
				if ids[id] == "" {
					continue
				}
				switch role {
				case "first-frame", "last-frame", "mask", "reference", "source-text":
				default:
					continue
				}
				n.Bindings = append(n.Bindings, hallBinding{ids[id], role, int(order)})
			}
		}
		if n.Type == "video" {
			mode, _ := meta["videoReferenceMode"].(string)
			if mode == "frames" || mode == "text" || mode == "all" {
				n.Metadata["videoReferenceMode"] = mode
			}
			if mode == "frames" || mode == "" {
				for i, key := range []string{"videoStartFrameNodeId", "videoEndFrameNodeId"} {
					rawID, _ := meta[key].(string)
					mapped := ids[rawID]
					if mapped == "" {
						continue
					}
					role := []string{"first-frame", "last-frame"}[i]
					found := false
					for j, b := range n.Bindings {
						if b.Role == role {
							found = true
							break
						}
						if b.NodeID == mapped && b.Role == "reference" {
							n.Bindings[j].Role = role
							found = true
							break
						}
					}
					if !found {
						n.Bindings = append(n.Bindings, hallBinding{mapped, role, i})
					}
				}
			}
		}
		content, _ := meta["content"].(string)
		if n.Type == "text" || n.Type == "script" {
			n.Metadata["content"] = content
		} else if !omit && n.Type != "frame" {
			key, _ := meta["storageKey"].(string)
			id := assets.ResourceID(key)
			if id == "" {
				id = assets.ResourceID(content)
			}
			if id != "" {
				kind := n.Type
				if kind == "drawing" {
					kind = "image"
				}
				idx, ok := slots[id]
				if !ok {
					idx = len(snap.Media)
					slots[id] = idx
					snap.Media = append(snap.Media, hallMedia{id, kind})
				}
				if snap.Media[idx].Kind != kind {
					return BadAuthRequest("媒体类型不一致")
				}
				n.Slot = idx
			} else if content != "" || key != "" {
				return BadAuthRequest("含未同步或外部媒体，请先转存到个人空间，或仅发布结构和提示词")
			}
		}
		for _, k := range []string{"prompt", "composerContent", "content"} {
			if text, ok := n.Metadata[k].(string); ok {
				n.Metadata[k] = hallMention.ReplaceAllStringFunc(text, func(token string) string {
					id := ids[token[len("@[node:"):len(token)-1]]
					if id == "" {
						return ""
					}
					return "@[node:" + id + "]"
				})
			}
		}
		snap.Nodes = append(snap.Nodes, n)
	}
	for _, e := range graph.Edges {
		if ids[e.From] == "" || ids[e.To] == "" {
			return BadAuthRequest("存在失效连线，请先修复")
		}
		snap.Connections = append(snap.Connections, hallEdge{ids[e.From], ids[e.To]})
	}
	return nil
}
func (s *Service) PreviewHall(user *model.User, in HallInput) (*hallPreview, error) {
	if user == nil || user.ID == "" {
		return nil, Unauthorized("请先登录")
	}
	if in.ID == "" || len(in.ID) > 100 {
		return nil, BadAuthRequest("请选择来源")
	}
	snap := hallSnapshot{Description: strings.TrimSpace(in.Description), Tags: strings.TrimSpace(in.Tags), Prompt: strings.TrimSpace(in.Prompt), Cover: in.Cover}
	if !in.Anonymous {
		snap.Author = user.DisplayName
	}
	var title string
	switch in.Source {
	case "canvas":
		c, err := s.repo.CanvasProjectForUser(user.ID, in.ID)
		if err != nil {
			return nil, NotFound("个人画布不存在或尚未同步")
		}
		title = c.Title
		snap.Kind = "canvas"
		if err := cleanHallGraph(c.PayloadJSON, &snap, in.OmitMedia); err != nil {
			return nil, err
		}
	case "resource":
		res, e := s.repo.ResourceForUser(user.ID, in.ID)
		if e != nil || res == nil || (res.Kind != "image" && res.Kind != "video") {
			return nil, NotFound("作品不存在")
		}
		snap.Kind = res.Kind
		snap.Media = []hallMedia{{res.ID, res.Kind}}
		title = "Untitled"
		if e := s.enrichHall(user.ID, in, &snap, nil); e != nil {
			return nil, e
		}
		if snap.Prompt != "" {
			title = string([]rune(snap.Prompt)[:min(48, len([]rune(snap.Prompt)))])
		}
	case "asset":
		a, err := s.repo.AssetForUser(user.ID, in.ID)
		if err != nil || a.Status == model.AssetVersionStatusArchived {
			return nil, NotFound("素材不存在或尚未同步")
		}
		title = a.Title
		snap.Kind = a.Kind
		switch a.Kind {
		case "image", "video":
			id, err := s.recommendationResourceID(a)
			if err != nil {
				return nil, err
			}
			snap.Media = []hallMedia{{id, a.Kind}}
			var payload map[string]any
			_ = json.Unmarshal([]byte(a.PayloadJSON), &payload)
			if e := s.enrichHall(user.ID, in, &snap, hallMap(payload["metadata"])); e != nil {
				return nil, e
			}
		case "text":
			var body struct {
				Data struct {
					Content string `json:"content"`
					Text    string `json:"text"`
				} `json:"data"`
			}
			if json.Unmarshal([]byte(a.PayloadJSON), &body) != nil {
				return nil, BadAuthRequest("文本读取失败")
			}
			if snap.Prompt == "" {
				snap.Prompt = body.Data.Content
				if snap.Prompt == "" {
					snap.Prompt = body.Data.Text
				}
			}
		default:
			return nil, BadAuthRequest("灵感仅支持图片、视频、文本与画布")
		}
	default:
		return nil, BadAuthRequest("无效来源")
	}
	if snap.Kind != "canvas" && in.Cover != 0 {
		return nil, BadAuthRequest("封面必须是作品本身")
	}
	if in.Title != "" {
		title = strings.TrimSpace(in.Title)
	}
	if !validHallLabels(title, snap.Description, snap.Tags) || utf8.RuneCountInString(snap.Prompt) > 16000 || in.Cover < 0 || in.Cover >= max(len(snap.Media), 1) {
		return nil, BadAuthRequest("请检查标题、描述、标签、提示词和封面")
	}
	for _, m := range snap.Media {
		if _, err := s.hallResource(user.ID, m); err != nil {
			return nil, err
		}
	}
	preview := &hallPreview{hallSnapshot: snap, Title: title}
	raw, err := json.Marshal(preview)
	if err != nil || len(raw) > 1<<20 {
		return nil, BadAuthRequest("快照过大")
	}
	preview.Digest = fmt.Sprintf("%x", sha256.Sum256(raw))
	last, err := s.repo.HallLast(user.ID, hallKey(user.ID, in.Source, in.ID))
	if err == nil {
		preview.Status = last.Status
		preview.Note = last.ReviewerNote
		// Only the owner preview may return the last draft. Never include it in a publication.
		if in.Title == "" && in.Digest == "" {
			var old hallSnapshot
			if json.Unmarshal([]byte(last.SnapshotJSON), &old) == nil && old.Kind == snap.Kind {
				preview.Previous = &hallDraft{Title: last.Title, Description: old.Description, Tags: old.Tags, Prompt: old.Prompt, Parameters: old.Parameters}
			}
		}
	} else if !errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, err
	}
	return preview, nil
}
func hallEntry(row *model.OfficialAssetRecommendation, snap hallSnapshot) model.InspirationPublication {
	return model.InspirationPublication{ID: row.AssetID, Owner: row.SubmitterID, Kind: snap.Kind, Title: row.Title, Description: snap.Description, Tags: snap.Tags, Author: snap.Author, Visible: true, Edition: row.ID, SnapshotJSON: row.SnapshotJSON, UpdatedAt: time.Now().UTC()}
}
func (s *Service) SubmitHall(user *model.User, in HallInput) (*model.OfficialAssetRecommendation, error) {
	if in.ConsentVersion != officialRecommendationConsentVersion {
		return nil, BadAuthRequest("请先确认公开授权")
	}
	preview, err := s.PreviewHall(user, in)
	if err != nil {
		return nil, err
	}
	if preview.Digest != in.Digest {
		return nil, BadAuthRequest("内容已变化，请重新预览")
	}
	if preview.Kind != "canvas" && strings.TrimSpace(preview.Prompt) == "" {
		return nil, BadAuthRequest("请填写可复用的提示词")
	}
	raw, err := json.Marshal(preview.hallSnapshot)
	if err != nil {
		return nil, err
	}
	now := time.Now().UTC()
	row := &model.OfficialAssetRecommendation{ID: "ins" + kernel.NewID(), AssetID: hallKey(user.ID, in.Source, in.ID), SubmitterID: user.ID, Title: preview.Title, Note: preview.Description, SnapshotJSON: string(raw), ConsentVersion: in.ConsentVersion, ConsentAt: &now, Status: model.OfficialAssetRecommendationPending, CreatedAt: now, UpdatedAt: now}
	if user.Role == model.UserRoleAdmin {
		row.Status = model.OfficialAssetRecommendationApproved
		row.ReviewedAt = &now
		row.ReviewerID = user.ID
	}
	err = s.repo.HallSubmit(row, hallEntry(row, preview.hallSnapshot))
	if errors.Is(err, gorm.ErrDuplicatedKey) {
		return nil, BadAuthRequest("已有待审核版本")
	}
	return row, err
}

func (s *Service) reviewHall(row *model.OfficialAssetRecommendation, fields map[string]any, approve bool) (*model.OfficialAssetRecommendation, error) {
	if row.Status != model.OfficialAssetRecommendationPending {
		return nil, BadAuthRequest("请等待用户重新提交")
	}
	var entry *model.InspirationPublication
	if approve {
		var snap hallSnapshot
		if row.ConsentAt == nil || row.ConsentVersion != officialRecommendationConsentVersion || json.Unmarshal([]byte(row.SnapshotJSON), &snap) != nil || snap.Kind == "" {
			return nil, BadAuthRequest("缺少授权或快照")
		}
		for _, m := range snap.Media {
			if _, err := s.hallResource(row.SubmitterID, m); err != nil {
				return nil, err
			}
		}
		v := hallEntry(row, snap)
		entry = &v
	}
	if err := s.repo.HallReview(row, fields, entry); err != nil {
		return nil, err
	}
	return s.repo.OfficialAssetRecommendationByID(row.ID)
}

type hallCard struct {
	model.InspirationPublication
	Prompt         string           `json:"prompt"`
	Cover          int              `json:"cover"`
	Parameters     map[string]any   `json:"parameters,omitempty"`
	Models         []map[string]any `json:"models,omitempty"`
	Roles          []string         `json:"roles,omitempty"`
	ReferenceKinds []string         `json:"referenceKinds,omitempty"`
	CoverKind      string           `json:"coverKind,omitempty"`
	Count          int              `json:"count"`
}

func (s *Service) ListHall(admin *model.User) ([]hallCard, error) {
	if admin != nil {
		if err := s.RequireAdmin(admin); err != nil {
			return nil, err
		}
	}
	rows, err := s.repo.HallList(admin != nil)
	if err != nil {
		return nil, err
	}
	out := make([]hallCard, 0, len(rows))
	for _, v := range rows {
		c := hallCard{InspirationPublication: v}
		if !v.Builtin {
			var snap hallSnapshot
			if err := json.Unmarshal([]byte(v.SnapshotJSON), &snap); err != nil {
				return nil, err
			}
			c.Parameters = snap.Parameters
			c.Roles = snap.Roles
			if snap.Kind != "canvas" && len(snap.Media) > 1 {
				for _, m := range snap.Media[1:] {
					c.ReferenceKinds = append(c.ReferenceKinds, m.Kind)
				}
			}
			for _, n := range snap.Nodes {
				p := map[string]any{}
				hallParameters(p, n.Metadata)
				if len(p) > 0 {
					p["mode"] = n.Type
					c.Models = append(c.Models, p)
				}
			}
			c.Prompt = snap.Prompt
			c.Count = len(snap.Nodes)
			c.Cover = snap.Cover
			if len(snap.Media) > 0 {
				c.CoverKind = snap.Media[snap.Cover].Kind
			}
			if v.Kind == "canvas" && c.Prompt == "" {
				for _, n := range snap.Nodes {
					if p, ok := n.Metadata["prompt"].(string); ok && p != "" {
						c.Prompt = p
						break
					}
				}
			}
		}
		out = append(out, c)
	}
	return out, nil
}
func (s *Service) EditHall(user *model.User, id string, in HallEdit) error {
	if err := s.RequireAdmin(user); err != nil {
		return err
	}
	if !validHallLabels(in.Title, in.Description, in.Tags) || in.Rank < 0 || in.Rank > 9999 {
		return BadAuthRequest("标题、简介、标签或排序无效")
	}
	return s.repo.HallUpdate(id, in.Edition, map[string]any{"title": strings.TrimSpace(in.Title), "description": strings.TrimSpace(in.Description), "tags": in.Tags, "visible": in.Visible, "rank": in.Rank})
}
func (s *Service) hallSnapshot(id, edition string) (*model.InspirationPublication, *hallSnapshot, error) {
	v, err := s.repo.HallItem(id)
	if err != nil || !v.Visible || v.Edition == "" || v.Edition != edition || v.Builtin {
		return nil, nil, NotFound("灵感已下架或更新，请刷新")
	}
	var snap hallSnapshot
	if err := json.Unmarshal([]byte(v.SnapshotJSON), &snap); err != nil {
		return nil, nil, err
	}
	return v, &snap, nil
}
func (s *Service) HallPrompts(id, edition string) (string, error) {
	_, snap, err := s.hallSnapshot(id, edition)
	if err != nil {
		return "", err
	}
	lines := []string{}
	if snap.Prompt != "" {
		lines = append(lines, snap.Prompt)
	}
	for _, n := range snap.Nodes {
		text, _ := n.Metadata["prompt"].(string)
		if text == "" {
			text, _ = n.Metadata["composerContent"].(string)
		}
		if text == "" {
			text, _ = n.Metadata["content"].(string)
		}
		if text != "" {
			lines = append(lines, n.ID+" · "+n.Title+"\n"+text)
		}
	}
	return strings.Join(lines, "\n\n"), nil
}
func (s *Service) HallDelivery(id, edition string, slot int, rangeHeader string) (*ResourceDelivery, error) {
	v, snap, err := s.hallSnapshot(id, edition)
	if err != nil {
		return nil, err
	}
	if slot < 0 || slot >= len(snap.Media) {
		return nil, NotFound("媒体不存在")
	}
	res, err := s.hallResource(v.Owner, snap.Media[slot])
	if err != nil {
		return nil, err
	}
	return s.PrepareResourceDelivery(v.Owner, res.ID, ResourceAccessOptions{}, rangeHeader)
}
func (s *Service) CopyHall(ctx context.Context, user *model.User, id, edition string) (*hallPreview, error) {
	if user == nil || user.ID == "" {
		return nil, Unauthorized("请先登录")
	}
	v, snap, err := s.hallSnapshot(id, edition)
	if err != nil {
		return nil, err
	}
	if v.Kind == "image" || v.Kind == "video" {
		if len(snap.Media) == 0 {
			return nil, BadAuthRequest("作品缺失")
		}
		// Copy only explicitly shared references, never use the output as its own input.
		snap.Media = snap.Media[1:]
	} else if v.Kind != "canvas" {
		return nil, BadAuthRequest("不是画布模板")
	}
	types := make([]string, 0, len(snap.Media))
	for i, m := range snap.Media {
		src, err := s.hallResource(v.Owner, m)
		if err != nil {
			return nil, err
		}
		types = append(types, src.MimeType)
		if user.ID == v.Owner {
			continue
		}
		// Use a separate namespace from client-selected upload keys.
		identity := fmt.Sprintf("h1%x", sha256.Sum256([]byte(v.ID+":"+src.ID)))[:64]
		key := &identity
		existing, err := s.resourceForUploadKey(user.ID, key)
		if err != nil {
			return nil, err
		}
		if existing != nil && existing.Status == model.ResourceStatusReady {
			snap.Media[i].ResourceID = existing.ID
			continue
		}
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		_, reader, err := s.OpenResource(v.Owner, src.ID)
		if err != nil {
			return nil, err
		}
		copy, _, err := s.storeResource(user.ID, src.Kind, "", src.MimeType, src.Size, src.Width, src.Height, src.DurationMs, &publicationReader{io.LimitedReader{R: reader, N: src.Size}}, key, false)
		reader.Close()
		if err != nil {
			return nil, err
		}
		snap.Media[i].ResourceID = copy.ID
	}
	return &hallPreview{hallSnapshot: *snap, Title: v.Title, MediaTypes: types}, nil
}
