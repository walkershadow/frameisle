import { readNodeGenerationSpec, generationSpecMetadata, validateGenerationSpec, bindingForNode } from "@/lib/canvas/generation-contract";
import { apiBaseURL } from "@/services/api/request";
import { recipeModel } from "@/lib/inspirations/recipe";
import type { AiConfig } from "@/stores/use-config-store";
import type { HallParameters, HallCard, HallPreview } from "@/services/api/hall";
import type { CreationInspiration } from "@/lib/inspirations/catalog";
import { canvasTemplateCards } from "@/lib/inspirations/canvas-templates";
import { resourceFileUrl, resourceStorageKey } from "@/services/api/resources";
import { createClientUUID } from "@/lib/client-id";
export function publishedCards(rows: HallCard[]): CreationInspiration[] {
    const result: CreationInspiration[] = [];
    for (const row of rows) {
        if (!row.visible) continue;
        const tags = row.tags
            ?.split(/[,，]/)
            .map((t) => t.trim())
            .filter(Boolean);
        if (row.builtin) {
            const card = canvasTemplateCards.find((c) => c.canvasTemplateId === row.id);
            if (card) result.push({ ...card, title: row.title, description: row.description || card.description, tags, hallRank: row.rank, english: row.title === card.title && !row.description ? card.english : undefined });
            continue;
        }
        const media = String(apiBaseURL).replace(/\/$/, "") + "/public/inspirations/hall/" + row.id + "/" + row.edition + "/" + row.cover;
        result.push({
            id: "publication:" + row.id,
            sourceId: "original",
            credit: row.author,
            title: row.title,
            description: row.description,
            mode: row.kind === "canvas" ? "video" : row.kind,
            canvasTemplateId: row.kind === "canvas" ? row.id : undefined,
            hallEdition: row.edition,
            hallCard: row,
            hallRank: row.rank,
            category: tags?.[0] || "UGC",
            tags,
            image: row.coverKind === "image" ? media : "",
            previewVideo: row.coverKind === "video" ? media : undefined,
            prompt: row.prompt,
            addedAt: row.updatedAt,
        });
    }
    return result;
}

export function instantiatePublishedCanvas(snapshot: HallPreview, config?: AiConfig) {
    const notices: string[] = [];
    if (!snapshot.nodes?.length) throw Error("画布模板为空");
    const ids = new Map(snapshot.nodes.map((n) => [n.id, createClientUUID()]));
    const nodes = snapshot.nodes.map(({ slot, bindings: _bindings, ...node }) => {
        const media = slot >= 0 ? snapshot.representations?.[slot] : undefined;
        if (slot >= 0 && !media) throw Error("画布媒体缺失");
        const metadata = { ...node.metadata };
        if (node.type === "video" && metadata.videoReferenceMode !== "all" && metadata.videoReferenceMode !== "text") {
            const start = _bindings?.find((b) => b.role === "first-frame");
            const end = _bindings?.find((b) => b.role === "last-frame");
            if (start || end) {
                metadata.videoReferenceMode = "frames";
                metadata.videoStartFrameNodeId = start ? ids.get(start.nodeId) : undefined;
                metadata.videoEndFrameNodeId = end ? ids.get(end.nodeId) : undefined;
            }
        }
        const p = metadata as unknown as HallParameters;
        if (config && (p.modelKey || p.logicalModelId) && ["image", "video", "audio", "text"].includes(node.type)) {
            const refs = snapshot.nodes?.filter((n) => snapshot.connections?.some((e) => e.fromNodeId === n.id && e.toNodeId === node.id)).map((n) => n.type);
            const { model, notice } = recipeModel(config, node.type as "image" | "video" | "audio" | "text", p, refs);
            delete p.logicalModelId;
            delete p.modelKey;
            if (model) metadata.model = model;
            if (notice) {
                notices.push((node.title || node.type) + " · " + notice);
                if (!model) node.title = "⚠ " + (node.title || node.type);
            }
        }
        for (const k of ["prompt", "composerContent", "content"] as const) {
            const text = metadata[k];
            if (text) metadata[k] = text.replace(/@\[node:([^\]]+)\]/g, (_, id) => (ids.has(id) ? "@[node:" + ids.get(id) + "]" : ""));
        }
        if (media) {
            metadata.storageKey = resourceStorageKey(media.resourceId);
            metadata.content = resourceFileUrl(media.resourceId);
            metadata.status = "success";
        }
        return { ...node, parentId: node.parentId ? ids.get(node.parentId) : undefined, id: ids.get(node.id)!, metadata };
    });
    const byId = new Map(nodes.map((n) => [n.id, n]));
    snapshot.nodes.forEach((src, index) => {
        const node = nodes[index];
        if (!src.bindings?.length && !node.metadata.model) return;
        const spec = readNodeGenerationSpec(node);
        if (!spec) return;
        spec.referenceBindings = [...(src.bindings || [])]
            .sort((a, b) => a.order - b.order)
            .flatMap((ref, i) => {
                const input = byId.get(ids.get(ref.nodeId) || "");
                const binding = input && bindingForNode(input, i);
                return binding ? [{ ...binding, role: ref.role }] : [];
            });
        Object.assign(node.metadata, generationSpecMetadata(validateGenerationSpec(spec)));
    });
    const connections = (snapshot.connections || []).map((edge) => {
        const fromNodeId = ids.get(edge.fromNodeId),
            toNodeId = ids.get(edge.toNodeId);
        if (!fromNodeId || !toNodeId) throw Error("画布连线无效");
        return { id: createClientUUID(), fromNodeId, toNodeId };
    });
    return { nodes, connections, title: snapshot.title, notices };
}
