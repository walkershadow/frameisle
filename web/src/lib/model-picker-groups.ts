import { groupModelsByDisplayName, isDirectSystemModel, type DisplayModelGroup } from "@/lib/model-selection";
import { modelIcon, modelOptionName, PUBLIC_MODEL_CATALOG_ID, resolveModelChannel, type AiConfig } from "@/stores/use-config-store";

export type ModelPickerGroup = {
    key: string;
    label: string;
    icon: string;
    scope: "platform" | "personal" | "";
    kind: "product" | "channel";
    models: DisplayModelGroup[];
};

export function filterPickerGroups(groups: ModelPickerGroup[], query: string) {
    const normalize = (value: string) =>
        value
            .normalize("NFKC")
            .toLowerCase()
            .replace(/[\s._-]+/g, "");
    const terms = query.trim().split(/\s+/).map(normalize).filter(Boolean);
    if (!terms.length) return groups;
    return groups.flatMap((group) => {
        const models = group.models.filter((item) => {
            const names = [group.label, item.label, ...item.models.map((value) => modelOptionName(value))].map(normalize);
            return terms.every((term) => names.some((name) => name.includes(term)));
        });
        return models.length ? [{ ...group, models }] : [];
    });
}

export function modelGroupSubtitle(group: ModelPickerGroup, zh: boolean) {
    const count = group.models.length;
    const product = group.kind === "product";
    const unit = zh ? (product ? "个渠道" : "个模型") : " " + (product ? "channel" : "model") + (count === 1 ? "" : "s");
    const scope = group.scope === "platform" ? (zh ? "平台服务" : "Platform") : group.scope === "personal" ? (zh ? "我的模型" : "My models") : "";
    return [count + unit, scope].filter(Boolean).join(" · ");
}

export { isDirectSystemModel } from "@/lib/model-selection";

export function modelChannelLabel(config: AiConfig, value: string) {
    const channel = resolveModelChannel(config, value);
    const cost = channel.modelCosts?.find((item) => item.model === modelOptionName(value));
    if (channel.scope === "system") return cost?.channelLabel?.trim() || modelOptionName(value);
    return cost?.channelLabel?.trim() || channel.name || "未命名渠道";
}

// 一级按已设置的模型展示名跨渠道聚合，空值归入未分类；二级保留独立调用与售价。
export function groupModelsForPicker(config: AiConfig, options: string[], zh = true): ModelPickerGroup[] {
    const groups = new Map<string, ModelPickerGroup>();
    for (const channel of config.channels) {
        const models = options.filter((value) => resolveModelChannel(config, value).id === channel.id);
        const directModels = models.filter((value) => isDirectSystemModel(config, value));
        for (const value of directModels) {
            const cost = channel.modelCosts?.find((item) => item.model === modelOptionName(value));
            const label = cost?.displayName?.trim() || "未分类";
            const key = JSON.stringify(["product", label]);
            let group = groups.get(key);
            if (!group) {
                group = { key, label: !zh && label === "未分类" ? "Uncategorized" : label, icon: modelIcon(config, value), scope: "platform", kind: "product", models: [] };
                groups.set(key, group);
            }
            group.models.push({ key: value, label: modelChannelLabel(config, value), models: [value] });
        }
        const otherModels = models.filter((value) => !isDirectSystemModel(config, value));
        if (otherModels.length) {
            const key = JSON.stringify(["channel", channel.id]);
            groups.set(key, {
                key,
                label: channel.scope === "system" ? (zh ? "系统模型" : "System models") : channel.name || (zh ? "未命名渠道" : "Unnamed channel"),
                icon: modelIcon(config, otherModels[0]),
                scope: channel.id === PUBLIC_MODEL_CATALOG_ID ? "" : "personal",
                kind: "channel",
                models: groupModelsByDisplayName(config, otherModels),
            });
        }
    }
    return Array.from(groups.values());
}
