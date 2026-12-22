package app

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"yingce/backend/internal/assets"
)

var hallPublicValue = regexp.MustCompile(`^[\pL\pN_.:/ +@()-]{1,120}$`)

// Public recipes contain portable identifiers, never the provider configuration.
func hallParameters(out, raw map[string]any) {
	for _, k := range []string{"model", "channelModelKey", "modelKey", "logicalModelId", "size", "ratio", "aspectRatio", "quality", "imageResolution", "resolution", "vquality", "count", "durationSeconds", "videoSeconds", "seconds", "transparentBackground", "videoGenerateAudio", "generateAudio", "videoWatermark", "watermark", "audioVoice", "audioMode", "audioSpeed", "audioFormat", "audioLanguage", "audioDialect"} {
		v, ok := raw[k]
		if !ok {
			continue
		}
		str := fmt.Sprint(v)
		key := k
		switch k {
		case "model", "channelModelKey", "modelKey":
			key = "modelKey"
			_, after, found := strings.Cut(str, "::")
			if found {
				str = after
			}
		case "ratio", "aspectRatio":
			key = "size"
		case "resolution":
			key = "vquality"
		case "durationSeconds", "videoSeconds", "seconds", "count":
			if k != "count" {
				key = "seconds"
			}
			if n, err := strconv.Atoi(str); err == nil && n > 0 && n <= 3600 {
				out[key] = n
			}
			continue
		case "transparentBackground", "videoGenerateAudio", "generateAudio", "videoWatermark", "watermark":
			if k == "videoGenerateAudio" {
				key = "generateAudio"
			}
			if k == "videoWatermark" {
				key = "watermark"
			}
			if b, err := strconv.ParseBool(str); err == nil {
				out[key] = b
			}
			continue
		}
		if hallPublicValue.MatchString(str) && !strings.Contains(str, "//") && !strings.Contains(str, "::") && !strings.HasPrefix(str, "sk-") {
			out[key] = str
		}
	}
	if v, ok := raw["imageParameters"]; ok {
		params, _ := v.(map[string]any)
		if s, ok := v.(string); ok {
			_ = json.Unmarshal([]byte(s), &params)
		}
		safe := map[string]any{}
		for _, key := range []string{"seed", "steps", "guidance", "guidance_scale", "output_format", "output_compression", "background", "style", "quality", "aspect_ratio", "resolution"} {
			if x, ok := params[key]; ok && hallPublicValue.MatchString(fmt.Sprint(x)) && !strings.Contains(fmt.Sprint(x), "//") {
				safe[key] = x
			}
		}
		if len(safe) > 0 {
			b, _ := json.Marshal(safe)
			out["imageParameters"] = string(b)
		}
	}
}

func hallMap(v any) map[string]any { m, _ := v.(map[string]any); return m }
func hallMediaID(v any) string {
	if s, ok := v.(string); ok {
		return assets.ResourceID(s)
	}
	m := hallMap(v)
	if id, ok := m["resourceId"].(string); ok && assets.ValidID(id) != "" {
		return id
	}
	for _, key := range []string{"storageKey", "url", "dataUrl", "resultUrl"} {
		if s, ok := m[key].(string); ok {
			if id := assets.ResourceID(s); id != "" {
				return id
			}
		}
	}
	return ""
}
func hallArray(v any) []any {
	if a, ok := v.([]any); ok {
		return a
	}
	if v == nil {
		return nil
	}
	return []any{v}
}
func hallOutputMatches(raw, kind, id string) bool {
	var result map[string]any
	if json.Unmarshal([]byte(raw), &result) != nil {
		return false
	}
	for _, key := range []string{kind, kind + "s", "url", "resultUrl", "outputUrl"} {
		for _, v := range hallArray(result[key]) {
			if hallMediaID(v) == id {
				return true
			}
		}
	}
	return false
}

func (s *Service) enrichHall(owner string, in HallInput, snap *hallSnapshot, fallback map[string]any) error {
	id := snap.Media[0].ResourceID
	params := map[string]any{}
	hallParameters(params, fallback)
	if snap.Prompt == "" {
		snap.Prompt, _ = fallback["prompt"].(string)
	}
	tasks, err := s.repo.HallOutputCandidates(owner, id)
	if err != nil {
		return err
	}
	for _, task := range tasks {
		if !hallOutputMatches(task.ResultJSON, snap.Kind, id) {
			continue
		}
		var input map[string]any
		_ = json.Unmarshal([]byte(task.InputJSON), &input)
		wb := hallMap(input["workbench"])
		if wb == nil {
			wb = hallMap(hallMap(input["metadata"])["workbench"])
		}
		params = map[string]any{}
		editable := hallMap(input["editable"])
		hallParameters(params, hallMap(editable["parameters"]))
		hallParameters(params, hallMap(wb["parameters"]))
		hallParameters(params, hallMap(input["config"]))
		hallParameters(params, map[string]any{"model": task.Model, "logicalModelId": task.LogicalModelID})
		if in.Prompt == "" {
			snap.Prompt = task.Prompt
			if snap.Prompt == "" {
				snap.Prompt, _ = input["prompt"].(string)
			}
		}
		refs := hallArray(wb["references"])
		if len(refs) == 0 {
			refs = hallArray(editable["references"])
		}
		if len(refs) == 0 {
			for _, key := range []string{"referenceImages", "referenceVideos", "referenceAudios"} {
				refs = append(refs, hallArray(input[key])...)
			}
		}
		for _, ref := range refs {
			rid := hallMediaID(ref)
			if rid == "" || rid == id {
				continue
			}
			snap.ReferenceCount++
			if !in.ShareReferences {
				continue
			}
			if len(snap.Media) > 32 {
				return BadAuthRequest("参考素材过多")
			}
			res, e := s.repo.ResourceForUser(owner, rid)
			if e != nil || res == nil {
				return BadAuthRequest("参考素材不可用")
			}
			role, _ := hallMap(ref)["role"].(string)
			role = strings.ReplaceAll(role, "_", "-")
			if role != "first-frame" && role != "last-frame" {
				role = "reference"
			}
			snap.Roles = append(snap.Roles, role)
			snap.Media = append(snap.Media, hallMedia{rid, res.Kind})
		}
		break
	}
	if !in.HideParameters {
		if modelKey, ok := in.Parameters["modelKey"].(string); ok && modelKey != params["modelKey"] {
			delete(params, "logicalModelId")
		}
		for k, v := range in.Parameters {
			if v == "" {
				delete(params, k)
			}
		}
		hallParameters(params, in.Parameters)
		if snap.Kind == "image" {
			for _, k := range []string{"vquality", "seconds", "watermark", "generateAudio"} {
				delete(params, k)
			}
		} else {
			for _, k := range []string{"count", "quality", "imageResolution", "imageParameters", "transparentBackground"} {
				delete(params, k)
			}
		}
		snap.Parameters = params
	}

	return nil
}
