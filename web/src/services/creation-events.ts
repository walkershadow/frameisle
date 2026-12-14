import { createClientUUID } from "@/lib/client-id";
import { recordCreationEvent, type CreationEvent } from "@/services/api/creation-events";
import { useUserStore } from "@/stores/use-user-store";
import { modelOptionName, resolveModelChannel, type AiConfig } from "@/stores/use-config-store";

let pending = Promise.resolve();
let queued = 0;
export function trackCreationEvent(config: AiConfig, model: string, event: Omit<CreationEvent, "id" | "modelId">, expectedUserId?: string) {
    const userId = useUserStore.getState().user?.id;
    const privacy = navigator as Navigator & { globalPrivacyControl?: boolean };
    if (!userId || (expectedUserId !== undefined && userId !== expectedUserId) || privacy.doNotTrack === "1" || privacy.doNotTrack === "yes" || privacy.globalPrivacyControl || queued >= 100) return;
    const channel = resolveModelChannel(config, model);
    const modelId = channel.scope === "system" ? channel.modelCosts?.find((cost) => cost.model === modelOptionName(model))?.channelModelId : undefined;
    const payload: CreationEvent = { ...event, id: createClientUUID(), modelId };
    queued++;
    // Preserve funnel order, never block generation, and never send a previous user's event after an account switch.
    pending = pending
        .then(async () => {
            if (useUserStore.getState().user?.id !== userId) return;
            try {
                await recordCreationEvent(payload);
            } catch {
                console.warn("[creation-events] event_not_recorded");
            }
        })
        .finally(() => {
            queued--;
        });
}
