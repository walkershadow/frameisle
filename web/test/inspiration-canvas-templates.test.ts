import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { buildInspirationIndex } from "../build/inspiration-index";
import { canvasTemplateCards, instantiateCanvasTemplate, inspirationKind } from "../src/lib/inspirations/canvas-templates";
import { validateGenerationSpec } from "../src/lib/canvas/generation-contract";

describe("inspiration canvas templates", () => {
    test("each use produces independent nodes and references the new image", () => {
        for (const card of canvasTemplateCards) {
            expect(inspirationKind(card)).toBe("canvas");
            const a = instantiateCanvasTemplate(card.canvasTemplateId!, { image: "image-model", video: "video-model" });
            const b = instantiateCanvasTemplate(card.canvasTemplateId!, { image: "image-model", video: "video-model" });
            expect(a.nodes.every((node) => !b.nodes.some((other) => other.id === node.id))).toBe(true);
            const image = a.nodes.find((node) => node.type === "image")!;
            const video = a.nodes.find((node) => node.type === "video")!;
            const spec = validateGenerationSpec(video.metadata?.generationSpec);
            expect(spec.referenceBindings[0].nodeId).toBe(image.id);
            expect(spec.options.durationSeconds).toBe(10);
            expect(a.connections[0].fromNodeId).toBe(image.id);
            expect(a.connections[0].toNodeId).toBe(video.id);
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
});
