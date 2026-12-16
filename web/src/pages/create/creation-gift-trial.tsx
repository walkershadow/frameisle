import { isReward } from "@/lib/credit-balance";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { giftCreditModels } from "@/lib/gift-credit-models";
import { formatMicrocreditsExact } from "@/lib/credit-balance";
import { modelQuoteRequest } from "@/lib/model-pricing";
import { modelCompatibilityError } from "@/lib/model-selection";
import { modelOptionName, resolveModelChannel, type AiConfig } from "@/stores/use-config-store";
import { quoteModel } from "@/services/api/logical-models";
import type { CreditBalance } from "@/services/api/wallet";
import { trackCreationEvent } from "@/services/creation-events";
import { creationVideoConfig, creationVideoSettings } from "./creation-generation-config";

export type GiftTrial = ReturnType<typeof creationVideoSettings> & { model: string; amount: number };

export function CreationGiftTrial({ config, balance, onSelect }: { config: AiConfig; balance: CreditBalance; onSelect: (trial: GiftTrial, prompt: string) => void }) {
    const { t } = useTranslation();
    const models = useMemo(() => giftCreditModels(config, balance, "video"), [config, balance]);
    const [trial, setTrial] = useState<GiftTrial>();
    const [checking, setChecking] = useState(true);
    const shown = useRef(false);
    const amount = balance.grants
        .filter((g) => !isReward(g.kind))
        .filter(
            (grant) =>
                (!grant.scope.capabilities.length || grant.scope.capabilities.includes("video")) &&
                models.some((model) => !grant.scope.modelIds.length || grant.scope.modelIds.includes(resolveModelChannel(config, model).modelCosts?.find((cost) => cost.model === modelOptionName(model))?.channelModelId || "")) &&
                (grant.scope.capabilities.length || grant.scope.modelIds.length) &&
                Date.parse(grant.starts_at) <= Date.now() &&
                Date.parse(grant.expires_at) > Date.now(),
        )
        .reduce((total, grant) => total + BigInt(grant.available), BigInt(0));
    useEffect(() => {
        if (amount > BigInt(0) && !shown.current) {
            shown.current = true;
            trackCreationEvent(config, "", { event: "gift_shown", capability: "video" });
        }
    }, [amount, config]);
    useEffect(() => {
        const controller = new AbortController();
        setTrial(undefined);
        if (amount <= BigInt(0)) {
            setChecking(false);
            return;
        }
        setChecking(true);
        const costFor = (model: string) => resolveModelChannel(config, model).modelCosts?.find((cost) => cost.model === modelOptionName(model));
        const isFallback = (model: string) => modelOptionName(model) === "wb-seedance-2-fast" || costFor(model)?.modelKey === "wb-seedance-2-fast";
        // Keep onboarding lightweight even with hundreds of routes. Server quotes remain authoritative.
        const candidates = [...models].sort((a, b) => Number(isFallback(b)) - Number(isFallback(a)) || (costFor(a)?.unitPriceMicrocredits ?? Infinity) - (costFor(b)?.unitPriceMicrocredits ?? Infinity)).slice(0, 8);
        const timeout = window.setTimeout(() => {
            controller.abort();
            setChecking(false);
        }, 8000);
        void (async () => {
            for (const model of candidates) {
                if (controller.signal.aborted) return;
                const settings = creationVideoSettings(config, model, { ratio: "16:9", seconds: "5", videoQuality: "720" });
                const trialConfig = creationVideoConfig(config, model, settings);
                const requirements = { input: { textCount: 1, imageCount: 0, videoCount: 0, audioCount: 0, characterCount: 0 } };
                if (modelCompatibilityError(trialConfig, model, requirements)) continue;
                const request = modelQuoteRequest(trialConfig, model, "video", requirements);
                if (!request) continue;
                try {
                    const { quote } = await quoteModel(request, controller.signal);
                    if (controller.signal.aborted) return;
                    const id = resolveModelChannel(config, model).modelCosts?.find((cost) => cost.model === modelOptionName(model))?.channelModelId;
                    const available = balance.grants
                        .filter((g) => !isReward(g.kind))
                        .filter(
                            (grant) =>
                                Date.parse(grant.starts_at) <= Date.now() &&
                                Date.parse(grant.expires_at) > Date.now() &&
                                (!grant.scope.capabilities.length || grant.scope.capabilities.includes("video")) &&
                                (!grant.scope.modelIds.length || grant.scope.modelIds.includes(id || "")) &&
                                (grant.scope.capabilities.length || grant.scope.modelIds.length),
                        )
                        .reduce((sum, grant) => sum + BigInt(grant.available), BigInt(0));
                    if (Number.isSafeInteger(quote.amountMicrocredits) && quote.amountMicrocredits > 0 && BigInt(quote.amountMicrocredits) <= available) {
                        setTrial({ model, ...settings, amount: quote.amountMicrocredits });
                        break;
                    }
                } catch {
                    if (controller.signal.aborted) return;
                }
            }
            window.clearTimeout(timeout);
            if (!controller.signal.aborted) setChecking(false);
        })();
        return () => {
            window.clearTimeout(timeout);
            controller.abort();
        };
    }, [config, balance, models, amount]);
    if (amount <= BigInt(0)) return null;
    return (
        <aside className="rounded-xl border border-border bg-muted/40 p-4 mb-4" aria-label={t("giftCredits.trialTitle", { amount: formatMicrocreditsExact(amount.toString()) })}>
            <strong>{t("giftCredits.trialTitle", { amount: formatMicrocreditsExact(amount.toString()) })}</strong>
            <p className="text-sm text-muted-foreground my-2">{t("giftCredits.trialHint")}</p>
            {trial ? (
                <button
                    type="button"
                    className="underline font-medium"
                    onClick={() => {
                        trackCreationEvent(config, trial.model, { event: "trial_selected", capability: "video" });
                        onSelect(trial, t("giftCredits.trialPrompt"));
                    }}
                >
                    {t("giftCredits.trialAction", { amount: formatMicrocreditsExact(String(trial.amount)) })}
                </button>
            ) : (
                <p role="status" className="text-sm">
                    {checking ? t("giftCredits.trialChecking") : <Link to="/models">{t("giftCredits.trialUnavailable")}</Link>}
                </p>
            )}
        </aside>
    );
}
