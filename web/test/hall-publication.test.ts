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
    expect(a.nodes[0].metadata.storageKey).toBe("resource:my_copy");
    expect(a.connections[0].toNodeId).toBe(a.nodes[1].id);
    expect(a.nodes[1].metadata.prompt).toBe("@[node:" + a.nodes[0].id + "]");
    expect(a.nodes[1].metadata.generationSpec?.referenceBindings[0]).toMatchObject({ nodeId: a.nodes[0].id, role: "first-frame" });
    expect(() => instantiatePublishedCanvas({ ...snapshot, representations: [] })).toThrow();
});
