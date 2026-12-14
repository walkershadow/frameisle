import { expect, test } from "bun:test";
import { projectPreviewMedia, projectPreviewMediaList } from "../src/components/canvas/canvas-project-card";
import { CanvasNodeType, type CanvasNodeData } from "../src/types/canvas";

test("URL-backed canvas summaries retain image covers and video previews", () => {
    const nodes: CanvasNodeData[] = [
        { id: "video", type: CanvasNodeType.Video, title: "video", position: { x: 0, y: 0 }, width: 320, height: 180, metadata: { content: "https://example.com/sample.mp4" } },
        { id: "image", type: CanvasNodeType.Image, title: "image", position: { x: 0, y: 0 }, width: 320, height: 180, metadata: { content: "/inspirations/canvas/ugc-product.jpg" } },
    ];
    expect(projectPreviewMedia(nodes)?.url).toBe("/inspirations/canvas/ugc-product.jpg");
    expect(projectPreviewMediaList(nodes, 3).map((item) => item.node.id)).toEqual(["image", "video"]);
    expect(projectPreviewMedia([{ ...nodes[1], metadata: { content: "//example.com/image.jpg" } }])).toBeUndefined();
});
