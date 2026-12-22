import { useState, useEffect } from "react";
import { useEffectiveConfig } from "@/stores/use-config-store";
import { recipeText, recipeModel } from "@/lib/inspirations/recipe";
import { systemModelQuoteRequest } from "@/lib/model-pricing";
import { quoteModel } from "@/services/api/logical-models";
import type { HallCard } from "@/services/api/hall";
import { currentLocale } from "@/i18n";

export function HallSettings({ card, base }: { card: HallCard; base: string }) {
    const config = useEffectiveConfig();
    const zh = currentLocale() === "zh-CN";
    const [amount, setAmount] = useState<number>();
    const p = card.parameters || {};
    const resolved = card.kind === "image" || card.kind === "video" ? recipeModel(config, card.kind, p, card.referenceKinds) : undefined;
    const request = resolved?.model
        ? systemModelQuoteRequest(
              {
                  ...config,
                  model: resolved.model,
                  imageParameters: p.imageParameters || "{}",
                  transparentBackground: String(p.transparentBackground ?? config.transparentBackground),
                  size: p.size || config.size,
                  vquality: p.vquality || config.vquality,
                  videoSeconds: String(p.seconds || config.videoSeconds),
                  quality: p.quality || config.quality,
                  imageResolution: p.imageResolution || config.imageResolution,
                  count: String(p.count || 1),
                  videoGenerateAudio: String(p.generateAudio ?? config.videoGenerateAudio),
                  videoWatermark: String(p.watermark ?? config.videoWatermark),
              },
              resolved.model,
              resolved.requirements.capability,
              resolved.requirements,
          )
        : undefined;
    const key = JSON.stringify(request);
    useEffect(() => {
        setAmount(undefined);
        if (!key) return;
        const c = new AbortController();
        quoteModel(JSON.parse(key), c.signal)
            .then(({ quote }) => {
                if (!c.signal.aborted) setAmount(quote.amountMicrocredits / 1e6);
            })
            .catch(() => {
                if (!c.signal.aborted) setAmount(undefined);
            });
        return () => c.abort();
    }, [key]);
    return (
        <div className="grid gap-2 break-words text-sm">
            {card.models?.map((m, i) => (
                <div key={i}>
                    {i + 1} · {recipeText(m)}
                </div>
            ))}
            <div>{recipeText(p)}</div>
            {resolved?.notice && <small>{resolved.notice}</small>}
            <div className="flex flex-wrap gap-2">
                {card.referenceKinds?.map((kind, i) => {
                    const url = base + "/" + (i + 1);
                    return (
                        <div key={i}>
                            {kind === "video" ? <video controls className="w-28" src={url} /> : kind === "audio" ? <audio controls src={url} /> : <img className="size-20 object-contain" src={url} alt={String(i + 1)} />}
                            <small>{zh ? { "first-frame": "首帧", "last-frame": "尾帧", reference: "参考素材" }[card.roles?.[i] || "reference"] : card.roles?.[i]}</small>
                        </div>
                    );
                })}
            </div>
            {resolved && <small>{amount == null ? (zh ? "请在创作页确认报价" : "Check pricing in Create") : (zh ? "单次预估积分 " : "Estimated credits per request ") + amount.toLocaleString(undefined, { maximumFractionDigits: 6 })}</small>}
        </div>
    );
}
