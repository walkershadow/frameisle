import { selectableModelsByCapability, modelOptionName, type AiConfig } from "@/stores/use-config-store";
import { modelCompatibilityError, type ModelRequirements } from "@/lib/model-selection";
import { resolveGenerationSelection } from "@/lib/canvas/generation-contract";
import type { HallPreview, HallParameters } from "@/services/api/hall";
import type { CanvasNodeData } from "@/types/canvas";
import { currentLocale } from "@/i18n";

export function recipeModel(config: AiConfig, mode: "image" | "video" | "audio" | "text", p: HallParameters, kinds: string[] = []) {
    const options = selectableModelsByCapability({ ...config, channels: config.channels.filter((c) => c.enabled !== false) }, mode);
    const logical = p.logicalModelId ? resolveGenerationSelection(config, { kind: "logical", logicalModelId: p.logicalModelId }) : "";
    const preferred = mode === "video" ? config.videoModel : mode === "image" ? config.imageModel : mode === "audio" ? config.audioModel : config.textModel;
    const requirements: ModelRequirements = {
        capability: mode,
        input: { imageCount: kinds.filter((k) => k === "image").length, videoCount: kinds.filter((k) => k === "video").length, audioCount: kinds.filter((k) => k === "audio").length, characterCount: 0, textCount: 1 },
        imageSize: mode === "image" ? p.size : undefined,
        videoSeconds: p.seconds ? String(p.seconds) : undefined,
        options: { size: p.size, quality: p.quality, imageResolution: p.imageResolution, videoSeconds: p.seconds, vquality: p.vquality, transparentBackground: p.transparentBackground },
    };
    const matches = [logical, ...options.filter((v) => modelOptionName(v) === p.modelKey)].filter(Boolean);
    const model = [...matches, preferred, ...options].find((v) => v && options.includes(v) && !modelCompatibilityError(config, v, requirements)) || "";
    const original = p.modelKey || p.logicalModelId;
    const notice = !model ? (currentLocale() === "zh-CN" ? "没有兼容模型，请选择模型并检查参数" : "Choose a compatible model and check settings") : original && !matches.includes(model) ? original + " → " + modelOptionName(model) : "";
    return { model, notice, requirements };
}

export function recipeText(p?: HallParameters) {
    if (!p) return "";
    const zh = currentLocale() === "zh-CN";
    return [
        p.modelKey || p.logicalModelId,
        p.size,
        p.imageResolution,
        p.quality,
        p.vquality,
        p.seconds && p.seconds + "s",
        p.count && "×" + p.count,
        p.generateAudio != null && (p.generateAudio ? (zh ? "有声" : "Audio on") : zh ? "无声" : "Audio off"),
        p.watermark != null && (p.watermark ? (zh ? "有水印" : "Watermark on") : zh ? "无水印" : "Watermark off"),
        (p.transparentBackground === true || String(p.transparentBackground) === "true") && (zh ? "透明背景" : "Transparent"),
        p.imageParameters,
        p.audioVoice,
        p.audioMode,
        p.audioSpeed,
        p.audioFormat,
        p.audioLanguage,
        p.audioDialect,
    ]
        .filter(Boolean)
        .join(" · ");
}
export function mediaCanvas(s: HallPreview): HallPreview {
    if (s.kind !== "image" && s.kind !== "video") throw Error("Invalid media");
    const nodes: NonNullable<HallPreview["nodes"]> = (s.representations || []).map((m, i) => ({ id: "ref" + i, type: m.kind as CanvasNodeData["type"], slot: i, title: m.kind, width: 280, height: 280, position: { x: 0, y: i * 330 }, metadata: {} }));
    const connections = nodes.map((n) => ({ fromNodeId: n.id, toNodeId: "result" }));
    const bindings = nodes.map((n, i) => ({ nodeId: n.id, role: s.roles?.[i] || ("reference" as const), order: i }));
    const { seconds, transparentBackground, watermark, generateAudio, ...rest } = s.parameters || {};
    nodes.push({
        id: "result",
        type: s.kind,
        title: s.title,
        slot: -1,
        width: 360,
        height: 360,
        position: { x: 420, y: 0 },
        metadata: {
            ...rest,
            ...(transparentBackground != null ? { transparentBackground: String(transparentBackground) } : {}),
            ...(watermark != null ? { watermark: String(watermark) } : {}),
            ...(generateAudio != null ? { generateAudio: String(generateAudio) } : {}),
            ...(seconds ? { seconds: String(seconds) } : {}),
            prompt: s.prompt,
            composerContent: s.prompt,
            generationMode: s.kind,
        },
        bindings,
    });
    return { ...s, nodes, connections };
}
