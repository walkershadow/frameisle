import type { CreationInspiration } from "./catalog";
import type { CanvasNodeData, CanvasConnection } from "@/types/canvas";
import { createClientUUID } from "@/lib/client-id";
import data from "./canvas-template-data.json";

export const canvasTemplateCards: CreationInspiration[] = data.map((item) => ({
    id: `canvas:${item.id}`,
    canvasTemplateId: item.id,
    title: item.title,
    description: item.description,
    image: `/inspirations/canvas/${item.id}.jpg`,
    previewVideo: `/inspirations/canvas/${item.id}.mp4`,
    mode: "video",
    category: "UGC",
    sourceId: "original",
    sourceUrl: item.sourceUrl,
    english: {
        title: item.id === "ugc-product" ? "Creator-led product demo" : item.id === "ugc-kitchen" ? "Kitchen action · Pizza slicing" : "Fitness creator · Movement hook",
        description:
            item.id === "ugc-product"
                ? "Keep the creator and product consistent from a still image to a ten-second demo."
                : item.id === "ugc-kitchen"
                  ? "Build a kitchen action clip from a clear starting frame and timed movement."
                  : "Animate a full-body creator reference into a simple ten-second fitness hook.",
        provenance: "translated",
        prompt: `Edit the character, product or scene in the image node. Generate a 9:16 still with gpt-image-2.6-count-fd-1, then use the linked image as a reference for wb-seedance-2-fast at 720p for 10 seconds. Review identity, hands and object contact before adding captions. This model does not support reference-video motion transfer. Creating a canvas does not submit generation tasks.\n\nSample editing: ${item.id === "ugc-kitchen" ? "The opening artifact and distorted ending were removed; the central slicing action was slowed to ten seconds." : item.id === "ugc-fitness" ? "Brief opening artifacts were removed and the final frame held to reach ten seconds." : "Trimmed to ten seconds and optimized for web playback."}\n\nOriginal FrameIsle prompts inspired by the linked workflow.`,
    },
    prompt: `${item.description}\n\n1. 修改人物、商品或场景说明。\n2. 使用 gpt-image-2.6-count-fd-1 生成首帧。\n3. 使用 wb-seedance-2-fast，引用首帧生成 9:16、720p、10 秒视频。\n4. 检查人物一致性、手部和动作，再剪辑字幕。\n\n样例后处理：${item.id === "ugc-kitchen" ? "去除异常首帧和工具变形尾段，保留核心切片动作并放慢至 10 秒。" : item.id === "ugc-fitness" ? "去除开头短暂白块并补齐尾帧至 10 秒。" : "截取前 10 秒并优化网页播放。"}\n创建画布不会自动提交生成任务。提示词为 FrameIsle 原创改编；参考链接提供流程灵感。`,
}));

export function inspirationKind(item: CreationInspiration) {
    return item.canvasTemplateId ? "canvas" : item.mode;
}

/** Only shipped, credential-free recipes can create canvases. Never clone account tasks or resource IDs. */
export function instantiateCanvasTemplate(id: string, models: { image: string; video: string }, uuid = createClientUUID) {
    const template = data.find((item) => item.id === id);
    if (!template) throw new Error("画布模板不存在");
    const briefId = uuid(),
        imageId = uuid(),
        videoId = uuid();
    const nodes: CanvasNodeData[] = [
        {
            id: briefId,
            type: "text",
            title: "使用说明与审片",
            position: { x: 0, y: 0 },
            width: 400,
            height: 450,
            metadata: {
                textFormat: "markdown",
                content: `${template.description}\n\n先修改图片节点中的人物或商品描述并生成首帧，然后生成视频。视频节点已引用图片节点的最新结果。\n\n图片模型：gpt-image-2.6-count-fd-1\n视频模型：wb-seedance-2-fast / 10 秒 / 720p / 9:16\n\n检查人物、服装、商品外观、手指与动作连续性。字幕和配音可在成片后补充。模型不支持参考视频，因此这里使用原创动作描述，并非精确动作迁移。\n\n流程参考：${template.sourceUrl}\n提示词为原创改编，创建不会自动生成或扣费。`,
            },
        },
        {
            id: imageId,
            type: "image",
            title: "01 · 生成人物场景首帧",
            position: { x: 460, y: 0 },
            width: 320,
            height: 570,
            metadata: { status: "idle", model: models.image, prompt: template.imagePrompt, composerContent: template.imagePrompt, generationMode: "image", size: "9:16", imageResolution: "1k", count: 1 },
        },
        {
            id: videoId,
            type: "video",
            title: "02 · 首帧生成 10 秒视频",
            position: { x: 860, y: 0 },
            width: 320,
            height: 570,
            metadata: {
                status: "idle",
                model: models.video,
                prompt: template.videoPrompt,
                composerContent: template.videoPrompt,
                generationMode: "video",
                size: "9:16",
                seconds: "10",
                vquality: "720p",
                generationSpec: {
                    version: 1,
                    mode: "video",
                    prompt: template.videoPrompt,
                    options: { size: "9:16", durationSeconds: 10, resolution: "720p" },
                    referenceBindings: [{ id: uuid(), nodeId: imageId, mediaType: "image", role: "reference", order: 0, resolution: "latest" }],
                    textInputMode: "prompt-only",
                },
            },
        },
    ];
    const connections: CanvasConnection[] = [{ id: uuid(), fromNodeId: imageId, toNodeId: videoId }];
    return { title: template.title, nodes, connections };
}
