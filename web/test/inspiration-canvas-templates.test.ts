import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { buildInspirationIndex } from "../build/inspiration-index";
import { canvasTemplateCards, instantiateCanvasTemplate, inspirationKind } from "../src/lib/inspirations/canvas-templates";
import { readNodeGenerationSpec, validateGenerationSpec } from "../src/lib/canvas/generation-contract";
import { encodeChannelModel } from "../src/stores/config-model-options";

describe("inspiration canvas templates", () => {
    test("each use produces independent nodes and references the new image", () => {
        for (const card of canvasTemplateCards) {
            expect(inspirationKind(card)).toBe("canvas");
            const a = instantiateCanvasTemplate(card.canvasTemplateId!, { image: "image-model", video: "video-model" });
            const b = instantiateCanvasTemplate(card.canvasTemplateId!, { image: "image-model", video: "video-model" });
            expect(a.nodes.every((node) => !b.nodes.some((other) => other.id === node.id))).toBe(true);
            const images = a.nodes.filter((node) => node.type === "image");
            const videos = a.nodes.filter((node) => node.type === "video");
            expect(images).toHaveLength(9);
            expect(videos).toHaveLength(2);
            const [hero, ...others] = images;
            for (const view of others.slice(0, 6)) {
                const spec = validateGenerationSpec(view.metadata?.generationSpec);
                expect(spec.referenceBindings.map((ref) => ref.nodeId)).toEqual([hero.id]);
                expect(spec.options.imageResolution).toBe("1k");
            }
            for (const scene of images.slice(7)) {
                const spec = validateGenerationSpec(scene.metadata?.generationSpec);
                expect(spec.referenceBindings).toHaveLength(3);
                expect(spec.referenceBindings[0].nodeId).toBe(hero.id);
            }
            videos.forEach((video, index) => {
                const spec = validateGenerationSpec(video.metadata?.generationSpec);
                expect(spec.referenceBindings[0].nodeId).toBe(images[7 + index].id);
                expect(spec.referenceBindings[0].role).toBe("first-frame");
                expect(spec.options.durationSeconds).toBe(10);
            });
            for (const node of [...images, ...videos]) {
                const spec = validateGenerationSpec(node.metadata?.generationSpec);
                for (const ref of spec.referenceBindings) {
                    expect(a.connections.some((edge) => edge.fromNodeId === ref.nodeId && edge.toNodeId === node.id)).toBe(true);
                    expect(a.nodes.some((source) => source.id === ref.nodeId)).toBe(true);
                }
                expect(node.metadata?.content).toMatch(/^\/inspirations\/canvas\//);
            }
            expect(new Set(others.slice(0, 6).map((node) => node.metadata?.content)).size).toBe(6);
            expect(new Set(videos.map((node) => node.metadata?.content)).size).toBe(2);
            expect(a.nodes.every((node) => !node.metadata?.taskId && node.metadata?.status !== "loading")).toBe(true);
        }
        expect(() => instantiateCanvasTemplate("untrusted", { image: "a", video: "b" })).toThrow();
    });
    test("lightweight index preserves every entry and resolves its complete bilingual prompt", () => {
        const dir = new URL("../public", import.meta.url).pathname;
        const files = buildInspirationIndex(dir);
        const index = JSON.parse(files.get("/inspirations/index.json")!);
        let originalBytes = 0,
            total = 0;
        for (const source of ["seedance", "haohaoxue", "youmind"]) {
            const raw = readFileSync(`${dir}/inspirations/${source}.json`, "utf8");
            originalBytes += Buffer.byteLength(raw);
            total += JSON.parse(raw).entries.length;
        }
        expect(index.entries.length).toBe(total);
        expect(Buffer.byteLength(files.get("/inspirations/index.json")!)).toBeLessThan(originalBytes / 4);
        for (const card of index.entries) {
            expect(card.prompt).toBe("");
            const detail = JSON.parse(files.get(card.detailPath)!);
            expect(detail.id).toBe(card.id);
            expect(detail.prompt.length).toBeGreaterThan(0);
            expect(detail.english.prompt.length).toBeGreaterThan(0);
        }
    });
    test("every public sample exists and generation resolves the designated model", () => {
        const modelKeys = { image: "gpt-image-2.6-count-fd-1", video: "wb-seedance-2-fast" };
        for (const card of canvasTemplateCards) {
            const canvas = instantiateCanvasTemplate(card.canvasTemplateId!, {
                image: encodeChannelModel("CHANNEL_000001", modelKeys.image),
                video: encodeChannelModel("CHANNEL_000001", modelKeys.video),
            });
            for (const node of canvas.nodes) {
                if (node.type !== "image" && node.type !== "video") continue;
                expect(existsSync(new URL(`../public${node.metadata?.content}`, import.meta.url))).toBe(true);
                expect(readNodeGenerationSpec(node)?.modelSelection).toEqual({ kind: "channel", channelId: "CHANNEL_000001", modelKey: modelKeys[node.type] });
            }
        }
    });
});
