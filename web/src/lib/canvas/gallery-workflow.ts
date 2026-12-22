import { translate } from "@/i18n";
import { createCanvasNode } from "@/lib/canvas/canvas-project-domain";
import { imageMetadata } from "@/lib/canvas/canvas-generation-task-sync";
import { bindingForNode, generationSpecMetadata, readNodeGenerationSpec } from "@/lib/canvas/generation-contract";
import { fitImageNodeSize, imageNodeSizeFromRatio } from "@/lib/canvas/canvas-node-size";
import type { GalleryImage } from "@/services/reference-gallery";
import type { Recipe } from "@/lib/reference-gallery";
import { CanvasNodeType, type CanvasNodeData, type Position } from "@/types/canvas";

export function galleryWorkflow(images: GalleryImage[], recipe: Recipe, center: Position, action: "images" | "workflow" | "connect" | "apply", existing?: CanvasNodeData) {
    const attach = action === "connect" || action === "apply";
    if (attach && (!existing || existing.type !== CanvasNodeType.Image || existing.metadata?.locked)) throw Error(translate("gallery.editable"));
    const target = attach
        ? existing && action === "apply"
            ? { ...existing, metadata: { ...existing.metadata } }
            : existing
        : action === "workflow"
          ? createCanvasNode(CanvasNodeType.Image, { x: center.x + 230, y: center.y }, { prompt: recipe.prompt, generationMode: "image", generationType: "edit", ...(recipe.aspect ? { size: recipe.aspect, imageSizeSource: "user" } : {}) })
          : undefined;
    if (target && action === "workflow" && recipe.aspect) {
        const size = imageNodeSizeFromRatio(recipe.aspect);
        if (!size) throw Error(translate("gallery.ratio"));
        target.position = { x: target.position.x + (target.width - size.width) / 2, y: target.position.y + (target.height - size.height) / 2 };
        Object.assign(target, size);
    }
    const cols = target ? Math.ceil(images.length / 3) : Math.ceil(Math.sqrt(images.length));
    const rows = Math.ceil(images.length / cols);
    const mid = target ? target.position.y + target.height / 2 : center.y;
    const right = target ? target.position.x - 120 : center.x + (cols * 300) / 2;
    const nodes = images.map(({ title, uploaded }, i) => {
        const { width, height } = fitImageNodeSize(uploaded.width, uploaded.height, 260, 260);
        const x = right - 300 * (cols - (i % cols) - 0.5),
            y = mid + 340 * (Math.floor(i / cols) - (rows - 1) / 2);
        // 保持搭配布局尺寸，避免重载按原图重新放大后遮挡相邻参考图。
        const node = createCanvasNode(CanvasNodeType.Image, { x, y }, { ...imageMetadata(uploaded), manualSize: true });
        return { ...node, title, width, height, position: { x: x - width / 2, y: y - height / 2 } };
    });
    const connections = target ? nodes.map((node) => ({ id: crypto.randomUUID(), fromNodeId: node.id, toNodeId: target.id })) : [];
    if (target && action === "apply") {
        const spec = readNodeGenerationSpec(target);
        if (!spec) throw Error(translate("gallery.editable"));
        target.metadata = { ...target.metadata, ...generationSpecMetadata({ ...spec, prompt: recipe.prompt }) };
    }
    if (target && action === "workflow") {
        const spec = readNodeGenerationSpec(target)!;
        spec.prompt = recipe.prompt;
        spec.referenceBindings = nodes.map((node, i) => bindingForNode(node, i)!);
        target.metadata = { ...target.metadata, ...generationSpecMetadata(spec) };
        nodes.push(target);
    }
    return { nodes, connections, target };
}
