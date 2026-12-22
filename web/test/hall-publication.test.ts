import { test, expect } from "bun:test";
import { publishedCards, instantiatePublishedCanvas } from "../src/services/inspiration-hall";
import type { HallCard, HallPreview } from "../src/services/api/hall";
test("only enabled editions are visible and builtin overrides retain workflow ids", () => {
    const row = { id: "ugc-product", kind: "canvas", visible: true, builtin: true, rank: 7, title: "Override", tags: "A，B" } as HallCard;
    const cards = publishedCards([row, { ...row, visible: false, id: "ugc-car" }]);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ canvasTemplateId: "ugc-product", title: "Override", hallRank: 7, tags: ["A", "B"] });
});
test("new canvas remaps links, first-frame binding, mentions and media", () => {
    const snapshot = {
        title: "copy",
        nodes: [
            { id: "n0", slot: 0, type: "image", metadata: {} },
            { id: "n1", slot: -1, type: "video", metadata: { prompt: "@[node:n0]" }, bindings: [{ nodeId: "n0", role: "first-frame", order: 0 }] },
        ],
        connections: [{ fromNodeId: "n0", toNodeId: "n1" }],
        representations: [{ resourceId: "my_copy", kind: "image" }],
    } as unknown as HallPreview;
    const a = instantiatePublishedCanvas(snapshot),
        b = instantiatePublishedCanvas(snapshot);
    expect(a.nodes[0].id).not.toBe(b.nodes[0].id);
    expect(a.nodes[1].metadata).toMatchObject({ videoReferenceMode: "frames", videoStartFrameNodeId: a.nodes[0].id });
    expect(b.nodes[1].metadata.videoStartFrameNodeId).toBe(b.nodes[0].id);
    expect(a.nodes[0].metadata.storageKey).toBe("resource:my_copy");
    expect(a.connections[0].toNodeId).toBe(a.nodes[1].id);
    expect(a.nodes[1].metadata.prompt).toBe("@[node:" + a.nodes[0].id + "]");
    expect(a.nodes[1].metadata.generationSpec?.referenceBindings[0]).toMatchObject({ nodeId: a.nodes[0].id, role: "first-frame" });
    expect(() => instantiatePublishedCanvas({ ...snapshot, representations: [] })).toThrow();
});
import { defaultConfig, type AiConfig } from "@/stores/use-config-store";
import { mediaCanvas, recipeModel } from "@/lib/inspirations/recipe";

const local = {
    ...defaultConfig,
    videoModel: "local::fallback",
    channels: [{ id: "local", scope: "user", enabled: true, models: ["fallback", "original"], modelCosts: ["fallback", "original"].map((model) => ({ model, capability: "video", protocol: "newapi" })) }],
} as unknown as AiConfig;
test("remix resolves the model on a local channel and preserves false and first frame", () => {
    const s = {
        title: "test",
        kind: "video",
        prompt: "pan",
        parameters: { modelKey: "original", generateAudio: false, watermark: false, seconds: 5, size: "9:16", vquality: "720p" },
        roles: ["first-frame"],
        representations: [{ kind: "image", resourceId: "copied" }],
    } as unknown as HallPreview;
    const result = instantiatePublishedCanvas(mediaCanvas(s), local);
    expect(result.notices).toEqual([]);
    expect(result.nodes[1].metadata.model).toBe("local::original");
    expect(result.nodes[1].metadata.generationSpec?.options).toMatchObject({ durationSeconds: 5, generateAudio: false, watermark: false, size: "9:16", resolution: "720p" });
    expect(result.nodes[1].metadata.generationSpec?.referenceBindings[0]).toMatchObject({ role: "first-frame", nodeId: result.nodes[0].id });
    expect(result.nodes[1].metadata.content).toBeUndefined();
});
test("missing models warn, never reuse disabled or unrelated channels", () => {
    const alt = recipeModel(local, "video", { modelKey: "removed" });
    expect(alt.model).toBe("local::fallback");
    expect(alt.notice).toContain("removed");
    const empty = recipeModel({ ...local, channels: local.channels.map((c) => ({ ...c, enabled: false })) }, "video", { modelKey: "original" });
    expect(empty.model).toBe("");
    expect(empty.notice).toBeTruthy();
});
