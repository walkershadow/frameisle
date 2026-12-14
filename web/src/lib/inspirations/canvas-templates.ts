import type { CreationInspiration } from "./catalog";
import type { CanvasNodeData, CanvasConnection } from "@/types/canvas";
import { createClientUUID } from "@/lib/client-id";
import { multiangleViews, multiangleViewPrompt } from "./multiangle-views";
import data from "./canvas-template-data.json";

type Template = {
    id: string;
    title: string;
    description: string;
    sourceUrl: string;
    imagePrompt: string;
    videoPrompt: string;
    heroPrompt?: string;
    heroSample?: string;
    secondImagePrompt: string;
    secondVideoPrompt: string;
};
const templates: Template[] = data;
const workflow = "先固定人物与商品基准，再分别生成六角度参考图，检查身份、服装与结构；引用基准和选定视图生成两个场景首帧，逐镜生成 10 秒视频，最后审片、选段和添加字幕。六视图用于一致性参考，不是六个必拍镜头。";
const workflowEnglish =
    "Lock the identity reference, generate six separate views, review consistency, then create two scene frames using selected views. Animate each scene for ten seconds, review and edit the selected takes. The six views are identity references, not six mandatory shots.";

export const canvasTemplateCards: CreationInspiration[] = templates.map((item) => ({
    id: `canvas:${item.id}`,
    canvasTemplateId: item.id,
    title: item.title,
    description: `${item.description} 六角度素材与双镜头工作流。`,
    image: `/inspirations/canvas/${item.id}.jpg`,
    previewVideo: `/inspirations/canvas/${item.id}.mp4`,
    mode: "video",
    category: "UGC",
    sourceId: "original",
    sourceUrl: item.sourceUrl,
    english: {
        title: ({ "ugc-product": "Product demo · Six-view workflow", "ugc-kitchen": "Kitchen action · Six-view workflow", "ugc-fitness": "Fitness creator · Six-view workflow", "ugc-car": "Car selfie · Six-view character" } as Record<string, string>)[
            item.id
        ],
        description: workflowEnglish,
        provenance: "translated",
        prompt: `${workflowEnglish}\n\nImages: gpt-image-2.6-count-fd-1. Videos: wb-seedance-2-fast, 720p, 9:16, 10 seconds per generation. Each node includes its own sample and editable prompt. Creating a canvas never starts generation. Samples are AI-generated; references inspire the workflow, not an endorsement.`,
    },
    prompt: `${workflow}\n\n图片模型：gpt-image-2.6-count-fd-1。视频模型：wb-seedance-2-fast / 720p / 9:16 / 每次 10 秒。每个节点含独立样例、提示词与明确引用。创建画布不会自动生成或扣费。已有样例不会随上游节点编辑而自动重生成，请按依赖顺序手动运行。`,
}));

export function inspirationKind(item: CreationInspiration) {
    return item.canvasTemplateId ? "canvas" : item.mode;
}

/** Public samples contain no account resource IDs; every use gets a fresh graph. */
export function instantiateCanvasTemplate(id: string, models: { image: string; video: string }, uuid = createClientUUID) {
    const template = templates.find((item) => item.id === id);
    if (!template) throw new Error("画布模板不存在");
    const nodes: CanvasNodeData[] = [];
    const connections: CanvasConnection[] = [];
    const addMedia = (type: "image" | "video", title: string, prompt: string, filename: string, x: number, y: number, refs: string[] = []) => {
        const nodeId = uuid();
        nodes.push({
            id: nodeId,
            type,
            title,
            position: { x, y },
            width: 300,
            height: 534,
            metadata: {
                status: "success",
                model: models[type],
                content: `/inspirations/canvas/${filename}`,
                prompt,
                composerContent: prompt,
                generationMode: type,
                size: "9:16",
                ...(type === "image" ? { imageResolution: "1k", count: 1 } : { seconds: "10", vquality: "720p" }),
                generationSpec: {
                    version: 1,
                    mode: type,
                    prompt,
                    options: type === "image" ? { size: "9:16", imageResolution: "1k", count: 1 } : { size: "9:16", durationSeconds: 10, resolution: "720p" },
                    referenceBindings: refs.map((nodeId, order) => ({ id: uuid(), nodeId, mediaType: "image", role: type === "video" ? "first-frame" : "reference", order, resolution: "latest" })),
                    textInputMode: "prompt-only",
                },
            },
        });
        for (const fromNodeId of refs) connections.push({ id: uuid(), fromNodeId, toNodeId: nodeId });
        return nodeId;
    };
    nodes.push({
        id: uuid(),
        type: "text",
        title: "00 · 工作流与生成顺序",
        position: { x: 0, y: 0 },
        width: 420,
        height: 550,
        metadata: {
            textFormat: "markdown",
            content: `# ${template.title}\n\n${workflow}\n\n1. 修改并生成基准图。\n2. 六视图分别引用同一基准，不逐张串联，避免累积漂移。\n3. 审核六视图后生成场景 A/B；保留商品基准用于外观参照。\n4. 分别生成每镜 10 秒视频。\n5. 选用各镜最好片段，再剪辑字幕；连线表示依赖，不自动执行。\n\n图片：gpt-image-2.6-count-fd-1\n视频：wb-seedance-2-fast / 10s / 720p / 9:16\n\n参考：${template.sourceUrl}\n原创 AI 样例；创建不扣费，点击生成才提交任务。`,
        },
    });
    const hero = addMedia("image", "01 · 人物／商品基准", template.heroPrompt || template.imagePrompt, template.heroSample || `${id}.jpg`, 480, 0);
    const wardrobe = id === "ugc-product" ? " Keep the off-white T-shirt and full-length olive-green wide-leg trousers down to the shoes, never shorts." : "";
    const views = multiangleViews.map((view, i) => addMedia("image", `02.${i + 1} · ${view.title}`, multiangleViewPrompt(view.instruction) + wardrobe, `${id}-${view.id}.jpg`, 900 + (i % 3) * 350, Math.floor(i / 3) * 620, [hero]));
    const scenePrompt = (prompt: string) =>
        `Use image 1 as the primary identity and product reference; the remaining selected views confirm facial structure, hair and clothing. Preserve the same person and any product. Produce ONE scene frame, never a reference grid. ${prompt}`;
    const a = addMedia("image", "03.A · 场景首帧", scenePrompt(template.imagePrompt), `${id}.jpg`, 2050, 0, [hero, views[3], views[4]]);
    const b = addMedia("image", "03.B · 补充镜头首帧", scenePrompt(template.secondImagePrompt), `${id}-scene-b.jpg`, 2050, 620, [hero, views[3], views[1]]);
    addMedia("video", "04.A · 镜头 A / 每次生成 10 秒", template.videoPrompt, `${id}.mp4`, 2450, 0, [a]);
    addMedia("video", "04.B · 镜头 B / 每次生成 10 秒", template.secondVideoPrompt, `${id}-scene-b.mp4`, 2450, 620, [b]);
    nodes.push({
        id: uuid(),
        type: "text",
        title: "05 · 审片与剪辑",
        position: { x: 2850, y: 0 },
        width: 450,
        height: 620,
        metadata: {
            textFormat: "markdown",
            content:
                "## 一致性检查\n- 对比正面、侧面和背面：脸型、发际线、头饰、服装剪裁是否一致。\n- 商品外形、手部、道具接触与镜头动作逐项检查。多视图不能保证零漂移。\n- 场景图换机位与景别，不能直接把灰底六视图当作场景视频首帧。\n\n## 剪辑建议\n镜头 A 选 3–5 秒作为开头，镜头 B 选 3–5 秒补充动作或细节。10 秒是单次生成长度，不要求成片保留全部素材。六视图可另行拼版展示。\n\n## 已有样例\n样例为 AI 生成且经过抽帧检查。视频样例可能裁去异常片段，预览时长不等于单次生成时长。字幕与配音按用途另加，发布时注明 AI 生成与流程参考来源。",
        },
    });
    // Library summaries retain only a few media nodes; keep both scene videos discoverable.
    const previewNodes = [nodes[0], nodes[1], ...nodes.filter((node) => node.type === "video"), ...nodes.slice(2).filter((node) => node.type !== "video")];
    return { title: template.title, nodes: previewNodes, connections };
}
