import { copyHall, fetchHall } from "@/services/api/hall";
import { instantiatePublishedCanvas } from "./inspiration-hall";
import { instantiateCanvasTemplate } from "@/lib/inspirations/canvas-templates";
import { encodeChannelModel, useConfigStore } from "@/stores/use-config-store";
import { useUserStore } from "@/stores/use-user-store";
import { getActiveUserScope } from "@/lib/user-scope";
import { useCanvasStore, flushCanvasStorePersistence } from "@/stores/canvas/use-canvas-store";
import { createCanvasProjectWithRemoteSync, hasRemoteUserDataSyncSession } from "@/services/user-data-sync";

export async function createInspirationCanvas(templateId: string, edition?: string) {
    const user = useUserStore.getState().user;
    if (!user?.id) throw new Error("请先登录，再使用画布模板");
    if (!useCanvasStore.getState().hydrated || !hasRemoteUserDataSyncSession()) throw new Error("账号画布正在同步，请稍后重试");
    const scope = getActiveUserScope();
    if (edition) {
        const template = instantiatePublishedCanvas(await copyHall(templateId, edition));
        if (scope !== getActiveUserScope()) throw Error("账号已切换");
        const created = await createCanvasProjectWithRemoteSync(template.title, undefined, { nodes: template.nodes, connections: template.connections });
        await flushCanvasStorePersistence();
        if (scope !== getActiveUserScope()) throw Error("账号已切换");
        return created;
    }
    const active = (await fetchHall()).find((row) => row.builtin && row.id === templateId);
    if (!active || scope !== getActiveUserScope()) throw Error("模板已下架或账号已切换");
    const channels = useConfigStore.getState().config.channels;
    const select = (key: string) => {
        const channel = channels.find((item) => item.models.includes(key));
        if (!channel) throw new Error(`当前账号未提供模板模型 ${key}，请先检查模型配置`);
        return encodeChannelModel(channel.id, key);
    };
    const template = instantiateCanvasTemplate(templateId, { image: select("gpt-image-2.6-count-fd-1"), video: select("wb-seedance-2-fast") });
    for (const node of template.nodes) {
        if (node.type === "image" || node.type === "video") {
            const content = node.metadata?.content;
            if (typeof content !== "string" || !content.startsWith("/inspirations/canvas/")) throw new Error("模板样例地址无效");
            node.metadata = { ...node.metadata, content: new URL(content, window.location.origin).href };
        }
    }
    const created = await createCanvasProjectWithRemoteSync(active.title, undefined, { nodes: template.nodes, connections: template.connections });
    await flushCanvasStorePersistence();
    if (scope !== getActiveUserScope() || user.id !== useUserStore.getState().user?.id) throw new Error("账号已切换，请在原账号查看新建画布");
    return created;
}
