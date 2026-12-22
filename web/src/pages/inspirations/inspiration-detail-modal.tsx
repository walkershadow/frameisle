import { translate as translateStudio } from "@/i18n";
import { currentLocale } from "@/i18n";
import { HallSettings } from "./hall-settings";
import { fillablePrompt } from "@/lib/inspirations/resolve";
import { Button } from "antd";
import { Copy, ExternalLink, Heart, Pencil, Trash2, ArrowUpRight } from "lucide-react";
import { useState } from "react";

import { Tooltip } from "@/components/ui/base/tooltip";
import { AppModal } from "@/components/ui/product/app-modal";
import { MediaPlaceholder } from "@/components/ui/product/media-placeholder";
import { catalogIdOf, inspirationSourceOf, type CreationInspiration } from "@/lib/inspirations/catalog";
import { isCustomInspiration } from "@/lib/inspirations/resolve";
import { modeLabels } from "@/pages/create/creation-types";
import { useUserStore } from "@/stores/use-user-store";

function MetaRow({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <div className="flex min-w-0 items-baseline gap-3 text-xs leading-5">
            <span className="w-12 shrink-0 text-foreground/45">{label}</span>
            <span className="min-w-0 flex-1 text-foreground/78">{children}</span>
        </div>
    );
}

export function InspirationDetailModal({
    item,
    categoryLabel,
    favorite,
    onClose,
    onUse,
    onEdit,
    onDelete,
    onToggleFavorite,
    onCopy,
}: {
    item: CreationInspiration | null;
    categoryLabel: (item: CreationInspiration) => string;
    favorite: boolean;
    onClose: () => void;
    onUse: (item: CreationInspiration) => void;
    onEdit: (item: CreationInspiration) => void;
    onDelete: (item: CreationInspiration) => void;
    onToggleFavorite: (item: CreationInspiration) => void;
    onCopy: (text: string, label: string) => void;
}) {
    const showSources = useUserStore((state) => state.features.inspirationSourcesVisible);
    const [usingPrompt, setUsingPrompt] = useState(false);
    const source = item ? inspirationSourceOf(item) : null;
    const custom = item ? isCustomInspiration(catalogIdOf(item)) : false;

    return (
        <AppModal
            open={Boolean(item)}
            onCancel={onClose}
            width="min(1120px, calc(100vw - 32px))"
            title={null}
            footer={null}
            flush
            focusTriggerAfterClose={!usingPrompt}
            afterOpenChange={(visible) => {
                if (visible) setUsingPrompt(false);
            }}
        >
            {item ? (
                <div className="inspiration-detail-layout">
                    <div className="inspiration-detail-cover">
                        {item.previewVideo ? (
                            <video className="h-full w-full object-contain" controls playsInline preload="none" poster={item.image} src={item.previewVideo} aria-label={item.title} />
                        ) : item.image ? (
                            <InspirationCover key={item.image} image={item.image} />
                        ) : (
                            <div className="p-6 text-lg">{item.title}</div>
                        )}
                    </div>

                    <div className="inspiration-detail-panel">
                        <div className="inspiration-detail-content">
                            <div className="inspiration-detail-heading">
                                <div className="min-w-0">
                                    <h2 className="text-[var(--fs-heading,16px)] font-semibold leading-6 text-foreground">{item.title}</h2>
                                    {item.description ? <p className="mt-1 text-xs leading-5 text-foreground/58">{item.description}</p> : null}
                                </div>
                                <div className="inspiration-detail-actions flex shrink-0 items-center gap-2">
                                    <Tooltip title={favorite ? translateStudio("studioCopy.sdca60869e7d2") : translateStudio("studioCopy.s60a53514eb92")}>
                                        <button
                                            type="button"
                                            data-icon-only
                                            className="inspiration-icon-button"
                                            aria-label={favorite ? translateStudio("studioCopy.s9ed6238b2fb2") : translateStudio("studioCopy.s99de855950fa")}
                                            aria-pressed={favorite}
                                            onClick={() => onToggleFavorite(item)}
                                        >
                                            <span aria-hidden="true">
                                                <Heart className="size-4" fill={favorite ? "currentColor" : "none"} />
                                            </span>
                                        </button>
                                    </Tooltip>
                                    <Tooltip title={translateStudio("studioCopy.s051836569928")}>
                                        <button type="button" data-icon-only className="inspiration-icon-button" aria-label={translateStudio("studioCopy.s9e7d5a4fface")} onClick={() => onEdit(item)}>
                                            <span aria-hidden="true">
                                                <Pencil className="size-4" />
                                            </span>
                                        </button>
                                    </Tooltip>
                                    <Tooltip title={custom ? translateStudio("studioCopy.s2f9daa828907") : translateStudio("studioCopy.s524182417018")}>
                                        <button
                                            type="button"
                                            data-icon-only
                                            className="inspiration-icon-button"
                                            aria-label={custom ? translateStudio("studioCopy.s853be8cf8a92") : translateStudio("studioCopy.s86c82749bd9f")}
                                            onClick={() => onDelete(item)}
                                        >
                                            <span aria-hidden="true">
                                                <Trash2 className="size-4" />
                                            </span>
                                        </button>
                                    </Tooltip>
                                </div>
                            </div>

                            <div className="flex flex-col gap-2">
                                {showSources ? (
                                    <MetaRow label={translateStudio("studioCopy.sa488e93d69cc")}>
                                        {source?.name ?? (item.sourceId && item.sourceId !== "original" ? (source?.label ?? translateStudio("studioCopy.s44f150c6bfef")) : translateStudio("studioCopy.s91ba3a619f51"))}
                                        {item.credit ? ` · ${item.credit}` : ""}
                                    </MetaRow>
                                ) : null}
                                <MetaRow label={translateStudio("studioCopy.s515559957fd3")}>{categoryLabel(item)}</MetaRow>
                                <MetaRow label={translateStudio("studioCopy.sba40014ff496")}>
                                    {item.canvasTemplateId ? (currentLocale() === "zh-CN" ? "画布模板" : "Canvas template") : modeLabels[item.mode]}
                                    {item.ratio ? ` · ${item.ratio}` : ""}
                                </MetaRow>
                                {item.tags?.length ? (
                                    <MetaRow label={translateStudio("studioCopy.s1d0fd5f9336d")}>
                                        <span className="flex flex-wrap gap-2">
                                            {item.tags.map((tag) => (
                                                <span key={tag} className="inspiration-chip">
                                                    {tag}
                                                </span>
                                            ))}
                                        </span>
                                    </MetaRow>
                                ) : null}
                                {showSources && item.sourceUrl ? (
                                    <MetaRow label={translateStudio("studioCopy.s086f837f2809")}>
                                        <a className="inline-flex items-center gap-1 text-primary hover:underline" href={item.sourceUrl} target="_blank" rel="noreferrer">
                                            {translateStudio("studioCopy.s6cfae8849a19")}
                                            <ExternalLink className="size-3" />
                                        </a>
                                    </MetaRow>
                                ) : null}
                            </div>

                            {item.hallCard && <HallSettings card={item.hallCard} base={(item.previewVideo || item.image || "").replace(/\/\d+$/, "")} />}
                            <PromptSection
                                label={
                                    currentLocale() !== "zh-CN" && item.english
                                        ? translateStudio(item.english.provenance === "translated" ? "studio.translatedEnglish" : "studio.upstreamEnglish")
                                        : currentLocale() !== "zh-CN" && item.originalPrompt
                                          ? translateStudio("studio.untranslatedPrompt")
                                          : translateStudio("studioCopy.s4b47dbae97ba")
                                }
                                text={fillablePrompt(item)}
                                onCopy={onCopy}
                            />
                            {item.originalPrompt && item.originalPrompt !== fillablePrompt(item) ? <PromptSection label={translateStudio("studio.originalPrompt")} text={item.originalPrompt} onCopy={onCopy} /> : null}
                        </div>

                        <div className="inspiration-detail-footer">
                            {item.hallCard && (item.mode === "image" || item.mode === "video") && !item.canvasTemplateId ? (
                                <Button
                                    onClick={() => {
                                        onClose();
                                        onUse({ ...item, canvasTemplateId: item.hallCard!.id });
                                    }}
                                >
                                    {currentLocale() === "zh-CN" ? "在画布中使用" : "Use in canvas"}
                                </Button>
                            ) : (
                                <Button onClick={onClose}>{translateStudio("studioCopy.s3fd47edce45b")}</Button>
                            )}
                            <Button
                                type="primary"
                                icon={<ArrowUpRight className="size-4" />}
                                onClick={() => {
                                    setUsingPrompt(true);
                                    onClose();
                                    onUse(item);
                                }}
                            >
                                {item.canvasTemplateId
                                    ? currentLocale() === "zh-CN"
                                        ? "使用此画布模板"
                                        : "Use canvas template"
                                    : item.hallCard && item.mode !== "text"
                                      ? currentLocale() === "zh-CN"
                                          ? "做同款"
                                          : "Remix"
                                      : translateStudio("studioCopy.scb7310df3470")}
                            </Button>
                        </div>
                    </div>
                </div>
            ) : null}
        </AppModal>
    );
}

export function InspirationCover({ image }: { image: string }) {
    const [failed, setFailed] = useState(false);
    return failed ? <MediaPlaceholder failed /> : <img src={image} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
}

function PromptSection({ label, text, onCopy }: { label: string; text: string; onCopy: (text: string, label: string) => void }) {
    return (
        <section className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-medium text-foreground/58">{label}</h3>
                <Button size="small" icon={<Copy className="size-3.5" />} onClick={() => onCopy(text, label)}>
                    {translateStudio("studioCopy.s63d90d977348")}
                </Button>
            </div>
            <div className="inspiration-prompt-block">{text}</div>
        </section>
    );
}
