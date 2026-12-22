import { test, expect, describe } from "bun:test";
import { existsSync } from "node:fs";
import { collections, galleryOrigin, mergeGalleryPrompt, parseRecipe, receiveRecipe, referenceInfo, stageRecipe, takeRecipe, type Collection } from "../src/lib/reference-gallery";
import { galleryWorkflow } from "../src/lib/canvas/gallery-workflow";
import { ensureMediaNodeMinimumSize } from "../src/lib/canvas/canvas-node-size";
import { getCanvasNodesBounds, viewportForBounds } from "../src/lib/canvas/canvas-viewport";
import { readNodeGenerationSpec } from "../src/lib/canvas/generation-contract";

const recipe = parseRecipe({
    mode: "multi",
    aspect: "3:4",
    prompt: "手改提示词\n参考图 1 🍀",
    references: [
        { site: "portrait", id: "abc" },
        { site: "costume", id: "SPR-0001" },
        { site: "pose", id: "P001_front" },
        { site: "depth", id: "P001_front" },
    ],
});
const images = recipe.references.map((r, i) => ({ title: r.site, uploaded: { url: "/api/resources/" + i, storageKey: "resource:" + i, width: 400, height: 800, bytes: 123, mimeType: "image/png" } }));
describe("reference gallery", () => {
    test("preserves prompt on empty input and honors explicit merge policy", () => {
        expect(mergeGalleryPrompt("old", "new", "appendPrompt")).toBe("old\n\nnew");
        expect(mergeGalleryPrompt("old", "new", "keep")).toBe("old");
        expect(mergeGalleryPrompt("old", "new", "replace")).toBe("new");
        expect(mergeGalleryPrompt("old", " ", "replace")).toBe("old");
        expect(parseRecipe({ ...recipe, name: "  Look 1 ", quality: "fast" })).toEqual({ ...recipe, name: "Look 1", quality: "fast" });
    });
    test("apply updates a copy of the selected node and rejects locked targets", () => {
        const center = { x: 0, y: 0 };
        const target = galleryWorkflow(images, recipe, center, "workflow").target!;
        const updated = galleryWorkflow(images, { ...recipe, prompt: "new" }, center, "apply", target).target!;
        expect(updated.id).toBe(target.id);
        expect(readNodeGenerationSpec(updated)?.prompt).toBe("new");
        expect(readNodeGenerationSpec(target)?.prompt).toBe(recipe.prompt);
        expect(() => galleryWorkflow(images, recipe, center, "apply", { ...target, metadata: { locked: true } })).toThrow();
    });
    test("three real-size references stay separated and visible after reload", () => {
        const draft = galleryWorkflow(images.slice(0, 3), { ...recipe, references: recipe.references.slice(0, 3) }, { x: 0, y: 0 }, "workflow");
        const view = viewportForBounds(getCanvasNodesBounds(draft.nodes)!, { width: 1440, height: 960 });
        const restored = draft.nodes.map(ensureMediaNodeMinimumSize);
        for (const [index, node] of restored.entries()) {
            expect(node.position.x * view.k + view.x).toBeGreaterThan(0);
            expect(node.position.y * view.k + view.y).toBeGreaterThan(0);
            expect((node.position.x + node.width) * view.k + view.x).toBeLessThan(1440);
            expect((node.position.y + node.height) * view.k + view.y).toBeLessThan(960);
            for (const other of restored.slice(index + 1)) {
                expect(node.position.x + node.width <= other.position.x || node.position.y + node.height <= other.position.y).toBe(true);
            }
        }
    });
    test("only trusted source window and protocol version can offer a recipe", () => {
        const source = {} as Window;
        const event = { source, origin: galleryOrigin, data: { type: "frameisle.gallery", version: 1, recipe } } as MessageEvent;
        expect(receiveRecipe(event, source)).toEqual(recipe);
        expect(receiveRecipe(event, {} as Window)).toBeUndefined();
        expect(receiveRecipe({ ...event, origin: "https://example.org" } as MessageEvent, source)).toBeUndefined();
        expect(receiveRecipe({ ...event, data: { ...event.data, version: 2 } } as MessageEvent, source)).toBeUndefined();
    });
    test("arbitrary URLs and invalid selections rejected", () => {
        for (const references of [[], [{ site: "pose", id: "../x" }], [{ site: "constructor", id: "x" }], [{ site: "scene", id: "bad" }], Array(9).fill(recipe.references[0]), [recipe.references[0], recipe.references[0]]])
            expect(() => parseRecipe({ ...recipe, references })).toThrow();
        expect(() => parseRecipe({ ...recipe, aspect: "auto" })).toThrow();
        expect(() => parseRecipe({ ...recipe, prompt: "x".repeat(16001) })).toThrow();
        expect(recipe.references.map((item) => referenceInfo(item).url)).toEqual([
            "https://ai-portrait-gallery.pages.dev/img/full/abc.png",
            "https://ai-costume-gallery.pages.dev/png/SPR-0001.png",
            "https://ai-pose-gallery.pages.dev/img/P001_front.png",
            "https://ai-pose-depth-gallery.pages.dev/img/P001_front.png",
        ]);
    });
    test("every built-in collection points at existing files", () => {
        for (const site of Object.keys(collections) as Collection[]) for (const id of Object.keys(collections[site].items)) expect(existsSync("public" + referenceInfo({ site, id }).url)).toBe(true);
    });
    test("one-use ticket with scope and expiration", () => {
        const previous = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
        const data = new Map<string, string>();
        Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: { getItem: (k: string) => data.get(k), setItem: (k: string, v: string) => data.set(k, v), removeItem: (k: string) => data.delete(k) } });
        try {
            const key = stageRecipe(recipe, "a");
            expect(() => takeRecipe(key, "b")).toThrow();
            expect(takeRecipe(key, "a")).toEqual(recipe);
            expect(() => takeRecipe(key, "a")).toThrow();
            data.set("gallery:test", JSON.stringify({ recipe, scope: "a", expires: 1 }));
            expect(() => takeRecipe("test", "a")).toThrow();
        } finally {
            if (previous) Object.defineProperty(globalThis, "sessionStorage", previous);
            else Reflect.deleteProperty(globalThis, "sessionStorage");
        }
    });
    test("workflow preserves prompt, ratio and input ordering without generating", () => {
        const draft = galleryWorkflow(images, recipe, { x: 0, y: 0 }, "workflow");
        expect(draft.nodes).toHaveLength(5);
        const spec = readNodeGenerationSpec(draft.target!)!;
        expect(spec.prompt).toBe(recipe.prompt);
        expect(spec.options.size).toBe("3:4");
        expect(spec.referenceBindings.map((r) => r.nodeId)).toEqual(draft.nodes.slice(0, -1).map((n) => n.id));
        expect(draft.connections.map((c) => c.fromNodeId)).toEqual(spec.referenceBindings.map((r) => r.nodeId));
        expect(draft.connections.every((c) => c.toNodeId === draft.target!.id)).toBe(true);
        expect(draft.nodes[0].height / draft.nodes[0].width).toBe(2);
        expect(draft.target?.metadata?.content).toBeFalsy();
    });
    test("connect leaves original prompt intact, images-only never wires or creates a target", () => {
        const draft = galleryWorkflow(images, recipe, { x: 0, y: 0 }, "workflow");
        const target = draft.target!;
        const connected = galleryWorkflow(images, { ...recipe, prompt: "different" }, { x: 0, y: 0 }, "connect", target);
        expect(connected.nodes).toHaveLength(4);
        expect(connected.connections.every((c) => c.toNodeId === target.id)).toBe(true);
        expect(readNodeGenerationSpec(target)?.prompt).toBe(recipe.prompt);
        expect(() => galleryWorkflow(images, recipe, { x: 0, y: 0 }, "connect", { ...target, metadata: { locked: true } })).toThrow();
        expect(galleryWorkflow(images, recipe, { x: 0, y: 0 }, "images").connections).toHaveLength(0);
    });
});
