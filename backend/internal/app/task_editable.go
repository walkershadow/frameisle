package app

import (
	"encoding/json"
	"strings"
)

// This is an owner-only task-detail projection, not the provider configuration.
func publicTaskEditableInput(input map[string]any) map[string]any {
	mode := stringValue(input["mode"])
	if mode != "image" && mode != "video" && mode != "audio" {
		return nil
	}
	config, _ := input["config"].(map[string]any)
	// Completed tasks are projected again on startup and on reads. Revalidate the
	// compact representation with the same whitelist as a new task.
	if edit, ok := input["editable"].(map[string]any); ok && config == nil {
		params, _ := edit["parameters"].(map[string]any)
		if params == nil {
			params = map[string]any{}
		}
		if raw, ok := params["imageParameters"].(string); ok {
			var parsed map[string]any
			if json.Unmarshal([]byte(raw), &parsed) == nil {
				params["imageParameters"] = parsed
			}
		}
		restored := map[string]any{"mode": mode, "config": params}
		if edit["complete"] != true {
			restored["mask"] = true
		}
		refs, _ := edit["references"].([]any)
		for _, r := range refs {
			ref, _ := r.(map[string]any)
			kind := stringValue(ref["kind"])
			if kind == "image" || kind == "video" || kind == "audio" {
				key := "reference" + strings.ToUpper(kind[:1]) + kind[1:] + "s"
				group, _ := restored[key].([]any)
				restored[key] = append(group, ref)
			}
		}
		return publicTaskEditableInput(restored)
	}
	parameters := map[string]any{}
	complete := input["mask"] == nil && config != nil
	for _, key := range []string{"size", "quality", "imageResolution", "count", "transparentBackground", "videoSeconds", "vquality", "videoGenerateAudio", "videoWatermark", "audioVoice", "audioMode", "audioFormat", "audioSpeed", "audioLanguage", "audioDialect", "audioInstructions"} {
		switch value := config[key].(type) {
		case string:
			if len(value) <= 4000 && !strings.Contains(value, "://") {
				parameters[key] = value
			} else {
				complete = false
			}
		case float64, bool:
			parameters[key] = value
		}
	}
	refs := []map[string]any{}
	if values, ok := config["imageParameters"].(map[string]any); ok {
		safe := map[string]any{}
		for key, value := range values {
			lower := strings.ToLower(key)
			if strings.Contains(lower, "key") || strings.Contains(lower, "token") || strings.Contains(lower, "url") || strings.Contains(lower, "header") || strings.Contains(lower, "secret") {
				complete = false
				continue
			}
			switch scalar := value.(type) {
			case string:
				if len(scalar) <= 256 && !strings.Contains(scalar, "://") {
					safe[key] = scalar
				} else {
					complete = false
				}
			case float64, bool:
				safe[key] = scalar
			default:
				complete = false
			}
		}
		encoded, err := json.Marshal(safe)
		if err == nil {
			parameters["imageParameters"] = string(encoded)
		} else {
			complete = false
		}
	}
	for _, kind := range []string{"image", "video", "audio"} {
		key := "reference" + strings.ToUpper(kind[:1]) + kind[1:] + "s"
		items, _ := input[key].([]any)
		for _, item := range items {
			ref, _ := item.(map[string]any)
			storage := stringValue(ref["storageKey"])
			id := strings.TrimPrefix(storage, "resource:")
			if !strings.HasPrefix(storage, "resource:") || id == "" || strings.ContainsAny(id, "/\\?#") {
				complete = false
				continue
			}
			out := map[string]any{"kind": kind, "storageKey": storage}
			if role := stringValue(ref["role"]); role == "first_frame" || role == "last_frame" || role == "reference" {
				out["role"] = role
			}
			for _, field := range []string{"width", "height", "durationMs"} {
				if value, ok := ref[field].(float64); ok {
					out[field] = value
				}
			}
			refs = append(refs, out)
		}
	}
	return map[string]any{"parameters": parameters, "references": refs, "complete": complete}
}
