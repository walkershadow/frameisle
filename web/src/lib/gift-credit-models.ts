import { isReward } from "@/lib/credit-balance";
import type { CreditBalance } from "@/services/api/wallet";
import { modelOptionName, resolveModelChannel, selectableModelsByCapability, type AiConfig, type ModelCapability } from "@/stores/use-config-store";

export function giftCreditModels(config: AiConfig, balance: CreditBalance | null, capability: ModelCapability, now = Date.now()): string[] {
    if (!balance) return [];
    const grants = balance.grants.filter((g) => !isReward(g.kind)).filter((grant) => BigInt(grant.available) > BigInt(0) && Date.parse(grant.starts_at) <= now && now < Date.parse(grant.expires_at));
    return selectableModelsByCapability(config, capability).filter((model) => {
        const channel = resolveModelChannel(config, model);
        const cost = channel.modelCosts?.find((item) => item.model === modelOptionName(model));
        // 受限额度按实际渠道模型扣减，不能把同名模型或自动路由当成指定渠道。
        if (channel.scope !== "system" || !cost?.channelModelId || cost.available === false) return false;
        return grants.some(
            ({ scope }) => (scope.capabilities.length > 0 || scope.modelIds.length > 0) && (!scope.capabilities.length || scope.capabilities.includes(capability)) && (!scope.modelIds.length || scope.modelIds.includes(cost.channelModelId!)),
        );
    });
}

export function defaultGiftModel(config: AiConfig, capability: ModelCapability, eligible: string[], explicitModel?: string): string {
    const options = selectableModelsByCapability(config, capability);
    if (explicitModel && options.includes(explicitModel)) return explicitModel;
    if (eligible.length) return eligible[0];
    if (capability === "video") {
        const fallback = options.find((model) => {
            const cost = resolveModelChannel(config, model).modelCosts?.find((item) => item.model === modelOptionName(model));
            return modelOptionName(model) === "wb-seedance-2-fast" || cost?.modelKey === "wb-seedance-2-fast";
        });
        if (fallback) return fallback;
    }
    const configured = capability === "video" ? config.videoModel : capability === "image" ? config.imageModel : config.textModel;
    return options.includes(configured) ? configured : options[0] || "";
}
