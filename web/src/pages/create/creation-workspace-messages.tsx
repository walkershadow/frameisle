import { translate as translateStudio } from "@/i18n";
// 创作页消息流：用户消息、媒体结果、生成中占位、引用素材与预览。

import { conversationTimeFormatter, type CreationMessage } from "./creation-types";
import { creationMessageNeedsResultSync } from "./creation-conversations";
import { useAppearanceStore } from "@/stores/use-appearance-store";
import { AlertCircle, AlertTriangle, CircleStop, CloudOff, Copy, Download, FileText, Film, Image as ImageIcon, ImageOff, Maximize2, Music2, Pencil, RefreshCw, RotateCcw, UserRound, X, type LucideIcon, Blocks, Orbit } from "lucide-react";
import { GenerationToolCard, type GenerationToolStatus } from "@/components/ai/generation-tool-card";
import { GenerationPhaseSteps } from "@/components/ai/generation-phase-steps";
import { MessageReasoning } from "@/components/ai/message-reasoning";
import { AIMessageMarkdown } from "@/components/ai/ai-message-markdown";
import { WorkingDots } from "@/components/ai/working-indicator";
import { UserAvatar } from "@/components/layout/user-avatar";
import { generationErrorMessage } from "@/lib/generation-error";
import { isGenerationCostUncertainError } from "@/lib/canvas/canvas-generation-batch";
import { generationPhaseHint, generationPhaseLabel, generationPhaseStep, generationTaskPhase, generationTaskSavingState, generationTaskShowsProgress, type GenerationPhase } from "@/lib/generation-task-display";
import { useTaskElapsed } from "@/hooks/use-task-elapsed";
import { useEffect, useState, type CSSProperties, type ReactNode, type VideoHTMLAttributes } from "react";
import { useCopyText } from "@/hooks/use-copy-text";
import { type CreationReference, displayCreationPrompt } from "./creation-references";
import { useUserStore } from "@/stores/use-user-store";
import { type CreationAttachment, creationAttachmentKind, creationMediaAspectRatio, type CreationMode } from "./creation-assets";
import { resourceIdFromMediaUrl, getResourceAccess, resolveResourceAccessURL, resolveResourceUrl, resourceIdFromStorageKey } from "@/services/api/resources";
import { CachedResourceImage } from "@/components/cached-resource-image";
import { Tooltip } from "@/components/ui/base/tooltip";
import { useAssetStore, type Asset, type ImageAsset, type VideoAsset } from "@/stores/use-asset-store";
import { creationResultAssetIds, creationResultStorageKeys } from "@/lib/canvas/canvas-asset-handoff";
import { resolveMediaUrl } from "@/services/file-storage";
import { resolveImageUrl } from "@/services/image-storage";
import { Button } from "antd";
import { CanvasImagePreview } from "@/components/canvas/canvas-image-preview";
import { AppModal } from "@/components/ui/product/app-modal";
import { HallPublish, hallLabel } from "@/components/hall-publish";
import { workspaceTeamId as hallTeam } from "@/lib/workspace-routes";
import { creationResultEntries } from "./creation-result-urls";
import { CREATION_IMAGE_DRAG_TYPE } from "./creation-reference-drop";

export function CreationMessageView({
    item,
    shotNumber,
    onRetryFailure,
    onRefreshResult,
    onRecoverMedia,
    refreshingResult = false,
    onCreateVariant,
    onEditUserMessage,
    onContinueCanvas,
    openingCanvas,
}: {
    item: CreationMessage;
    shotNumber: number;
    onRetryFailure: () => void;
    onRefreshResult: () => void;
    onRecoverMedia: () => void;
    refreshingResult?: boolean;
    onCreateVariant: () => void;
    onEditUserMessage: (text: string) => void;
    onContinueCanvas: (ids?: string[]) => void;
    openingCanvas: boolean;
}) {
    const brandName = useAppearanceStore((state) => state.appearance.brandName);
    if (item.role === "user") return <CreationUserMessage item={item} shotNumber={shotNumber} onEditUserMessage={onEditUserMessage} />;
    const mode = item.mode || "text";
    const messageState = creationMessageState(item);
    const stateChip = messageState ? (
        <span className={`creation-message-state is-${messageState.tone}`}>
            {messageState.tone === "pending" || messageState.tone === "syncing" ? <i aria-hidden="true" /> : null}
            {messageState.label}
        </span>
    ) : null;
    const heading =
        mode !== "text" ? (
            <>
                {shotNumber > 0 ? (
                    <span className="creation-shot-badge">
                        {translateStudio("studioCopy.s601e41f3ade6")}
                        {shotNumber}
                    </span>
                ) : null}
                <span className="creation-message-mark">
                    <Orbit />
                </span>
                <strong>{mode === "image" ? translateStudio("create.message.imageGeneration") : translateStudio("nav.sidebar.toolboxVideo")}</strong>
                {item.status === "done" ? (
                    <span className="creation-message-progress-copy">
                        {translateStudio("studioCopy.sc84459f0729f")}
                        {mode === "video" ? translateStudio("studioCopy.sc20f7618d330") : translateStudio("studioCopy.s37e4e42c3141")}
                        {translateStudio("studioCopy.s80bfa30db209")}
                    </span>
                ) : null}
                {item.status === "done" ? (
                    <button type="button" className="creation-message-variant-action" onClick={onCreateVariant}>
                        <RefreshCw />
                        {translateStudio("studioCopy.s86eed28106bb")}
                    </button>
                ) : null}
                {item.createdAt ? <time dateTime={item.createdAt}>{formatMessageTime(item.createdAt)}</time> : null}
                {stateChip}
            </>
        ) : (
            <>
                {shotNumber > 0 ? (
                    <span className="creation-shot-badge">
                        {translateStudio("studioCopy.s601e41f3ade6")}
                        {shotNumber}
                    </span>
                ) : null}
                <span className="creation-message-mark">
                    <Orbit />
                </span>
                <strong>{brandName}</strong>
                {item.createdAt ? <time dateTime={item.createdAt}>{formatMessageTime(item.createdAt)}</time> : null}
                {stateChip}
            </>
        );
    const toolStatus: GenerationToolStatus = item.status === "pending" ? "running" : item.status === "error" ? "error" : item.status === "cancelled" ? "cancelled" : "completed";
    return (
        <article className={`creation-assistant-message is-${mode}`}>
            {mode === "text" ? (
                <>
                    <div className="creation-message-heading">{heading}</div>
                    {item.reasoning ? (
                        <div className="creation-message-reasoning-wrap">
                            <MessageReasoning reasoning={item.reasoning} isStreaming={item.status === "streaming"} />
                        </div>
                    ) : null}
                    <div className="creation-message-content">
                        {item.content ? (
                            <AIMessageMarkdown isStreaming={item.status === "streaming"}>{item.content}</AIMessageMarkdown>
                        ) : (
                            <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                                <WorkingDots dotSize={5} gap={2} />
                                <span>{translateStudio("studioCopy.sa8b8730c9611")}</span>
                            </span>
                        )}
                    </div>
                    {item.syncInterrupted && (item.status === "pending" || item.status === "streaming") ? (
                        <div className="creation-message-content">
                            <CreationSyncNotice refreshing={refreshingResult} onRefresh={onRefreshResult} onRetry={onRetryFailure} />
                        </div>
                    ) : null}
                </>
            ) : (
                <GenerationToolCard status={toolStatus} heading={heading}>
                    <MediaResult
                        item={item}
                        onRetryFailure={onRetryFailure}
                        onRefreshResult={onRefreshResult}
                        onRecoverMedia={onRecoverMedia}
                        refreshingResult={refreshingResult}
                        onCreateVariant={onCreateVariant}
                        onContinueCanvas={onContinueCanvas}
                        openingCanvas={openingCanvas}
                    />
                </GenerationToolCard>
            )}
            {item.error && mode === "text" ? (
                <div className="creation-message-error">
                    <span>{generationErrorMessage(item.error)}</span>
                    <button type="button" onClick={onRetryFailure}>
                        <RefreshCw />
                        {translateStudio("studioCopy.s3221a042ea36")}
                    </button>
                </div>
            ) : null}
        </article>
    );
}

type CreationMessageStateTone = "pending" | "syncing" | "sync" | "error" | "cancelled";

// 消息头部的状态标签：区分“生成中 / 重新连接中 / 结果待同步 / 生成失败 / 已停止”，不把页面没跟上说成生成失败。
function creationMessageState(item: CreationMessage): { tone: CreationMessageStateTone; label: string } | null {
    if (item.status === "pending" || item.status === "streaming")
        return item.syncInterrupted ? { tone: "syncing", label: translateStudio("studioCopy.sa8a9d4d1c366") } : item.status === "pending" ? { tone: "pending", label: translateStudio("studioCopy.s969ef41f7e5b") } : null;
    if (item.status === "cancelled") return { tone: "cancelled", label: translateStudio("studioCopy.sf006455e3baf") };
    if (item.status === "error") {
        if (creationMessageNeedsResultSync(item)) return { tone: "sync", label: translateStudio("studioCopy.s7702334acd76") };
        if (item.mediaRecoverable) return { tone: "sync", label: translateStudio("studioCopy.s8f52fe1c3c78") };
        return isGenerationCostUncertainError(item.error) ? { tone: "sync", label: translateStudio("account.wallet.ledger.uncertain") } : { tone: "error", label: translateStudio("studioCopy.s470f92db3d64") };
    }
    return null;
}

function CreationSyncNotice({ refreshing, onRefresh, onRetry }: { refreshing: boolean; onRefresh: () => void; onRetry: () => void }) {
    return (
        <div className="creation-sync-notice" role="status">
            <span>
                <CloudOff aria-hidden="true" />
                {translateStudio("studioCopy.s5ad84704793d")}
            </span>
            <button type="button" onClick={onRefresh} disabled={refreshing} aria-busy={refreshing || undefined}>
                <RefreshCw aria-hidden="true" className={refreshing ? "animate-spin" : undefined} />
                {refreshing ? translateStudio("studioCopy.s30fa38552623") : translateStudio("studioCopy.s130123e01753")}
            </button>
            {/* 原任务一直拿不到（例如已在任务中心删除）时的出口；点击后会先确认再次扣费。 */}
            <button type="button" className="is-quiet" onClick={onRetry}>
                {translateStudio("studioCopy.s3221a042ea36")}
            </button>
        </div>
    );
}

export function CreationUserMessage({ item, shotNumber, onEditUserMessage }: { item: CreationMessage; shotNumber: number; onEditUserMessage: (text: string) => void }) {
    const [previewUrl, setPreviewUrl] = useState("");
    const [previewStorageKey, setPreviewStorageKey] = useState<string | undefined>(undefined);
    const [previewType, setPreviewType] = useState<"image" | "video">("image");
    const copyText = useCopyText();
    const visiblePrompt = displayCreationPrompt(item.content, item.references || []);
    const user = useUserStore((state) => state.user);
    return (
        <article className="creation-user-message">
            <div className="creation-user-message-meta">
                {shotNumber > 0 ? (
                    <span className="creation-shot-badge">
                        {translateStudio("studioCopy.s601e41f3ade6")}
                        {shotNumber}
                    </span>
                ) : null}
                {item.createdAt ? <time dateTime={item.createdAt}>{formatMessageTime(item.createdAt)}</time> : null}
                <strong>{user?.displayName || translateStudio("create.message.you")}</strong>
                {user ? (
                    <UserAvatar user={user} className="creation-user-avatar" />
                ) : (
                    <span className="creation-user-avatar">
                        <UserRound />
                    </span>
                )}
            </div>
            <div className="creation-user-message-copy-wrap">
                <p>{visiblePrompt}</p>
            </div>
            {item.references?.length ? <CreationMessageReferences references={item.references} /> : null}
            {item.attachments?.length ? (
                <div className="creation-user-message-attachments">
                    {item.attachments.map((attachment) => {
                        const kind = creationAttachmentKind(attachment);
                        const previewable = kind === "image" || kind === "video";
                        const url = attachment.previewUrl || ("dataUrl" in attachment ? attachment.dataUrl : attachment.url) || "";
                        const imageUrl = kind === "image" ? resolveResourceUrl(attachment.storageKey, url) : "";
                        const previewUrl = kind === "image" ? imageUrl : url;
                        return (
                            <button
                                key={attachment.id}
                                type="button"
                                className={!previewable ? "is-file" : undefined}
                                onClick={() => {
                                    if (!previewable) return;
                                    setPreviewType(kind === "video" ? "video" : "image");
                                    setPreviewStorageKey(attachment.storageKey);
                                    setPreviewUrl(kind === "video" ? attachment.url || "" : previewUrl);
                                }}
                                aria-label={previewable ? translateStudio("studioCopy.s5c6b155b9669", { p0: attachment.name || translateStudio("studioCopy.sc7225dbf105e") }) : attachment.name || translateStudio("studioCopy.sc7225dbf105e")}
                                disabled={previewable && !previewUrl}
                            >
                                {kind === "video" ? (
                                    <CreationSignedVideo storageKey={attachment.storageKey} src={attachment.url || ""} poster={url !== attachment.url ? url : undefined} muted playsInline preload="metadata" />
                                ) : kind === "image" ? (
                                    <CachedResourceImage storageKey={attachment.storageKey} src={imageUrl} alt={attachment.name || translateStudio("studioCopy.sc7225dbf105e")} width={44} height={44} loading="lazy" decoding="async" />
                                ) : kind === "audio" ? (
                                    <Music2 />
                                ) : (
                                    <FileText />
                                )}
                                {previewable ? (
                                    <span aria-hidden="true">
                                        <Maximize2 />
                                    </span>
                                ) : null}
                            </button>
                        );
                    })}
                </div>
            ) : null}
            <div className="creation-user-message-actions">
                <Tooltip title={translateStudio("canvasA.artCritique.copyPrompt")}>
                    <button type="button" className="creation-user-message-copy" aria-label={translateStudio("canvasA.artCritique.copyPrompt")} onClick={() => copyText(visiblePrompt, translateStudio("studioCopy.s07ccffa34aa4"))}>
                        <Copy />
                    </button>
                </Tooltip>
                <Tooltip title={translateStudio("studioCopy.s2db071d7b427")}>
                    <button type="button" className="creation-user-message-edit" aria-label={translateStudio("studioCopy.sb52f59e63937")} onClick={() => onEditUserMessage(visiblePrompt)}>
                        <Pencil />
                    </button>
                </Tooltip>
            </div>
            <CreationMediaPreviewModal
                url={previewUrl}
                storageKey={previewStorageKey}
                type={previewType}
                onClose={() => {
                    setPreviewUrl("");
                    setPreviewStorageKey(undefined);
                }}
            />
        </article>
    );
}

export function MediaResult({
    item,
    onRetryFailure,
    onRefreshResult,
    onRecoverMedia,
    refreshingResult = false,
    onCreateVariant,
    onContinueCanvas,
    openingCanvas,
}: {
    item: CreationMessage;
    onRetryFailure: () => void;
    onRefreshResult: () => void;
    onRecoverMedia: () => void;
    refreshingResult?: boolean;
    onCreateVariant: () => void;
    onContinueCanvas: (ids?: string[]) => void;
    openingCanvas: boolean;
}) {
    const [previewUrl, setPreviewUrl] = useState("");
    const [previewStorageKey, setPreviewStorageKey] = useState<string | undefined>(undefined);
    const [previewType, setPreviewType] = useState<"image" | "video">("image");
    const assets = useAssetStore((state) => state.assets);
    const [publishId, setPublishId] = useState("");
    const storedResultUrls = item.resultUrls || [];
    const resultStorageKeys = item.resultStorageKeys?.length ? item.resultStorageKeys : creationResultStorageKeys(assets, { messageId: item.id, taskIds: item.taskIds || [], resultUrls: storedResultUrls });
    // 展示地址按 storageKey 保存；effect 重跑（素材库更新、续签）时不回退到历史 hint。
    const [resolvedByKey, setResolvedByKey] = useState<Record<string, string>>({});
    const [failedByKey, setFailedByKey] = useState<Record<string, boolean>>({});

    useEffect(() => {
        let active = true;
        const timers: ReturnType<typeof setTimeout>[] = [];
        const updateResultUrl = (storageKey: string, url: string) => {
            if (!active || !url) return;
            setResolvedByKey((current) => (current[storageKey] === url ? current : { ...current, [storageKey]: url }));
        };
        const refreshRemote = async (index: number, storageKey: string): Promise<void> => {
            try {
                const access = await getResourceAccess(storageKey, "display");
                if (!active) return;
                updateResultUrl(storageKey, resolveResourceAccessURL(access.url));
                const refreshAt = access.refreshAt ? new Date(access.refreshAt).getTime() : Number.NaN;
                const expiresAt = access.expiresAt ? new Date(access.expiresAt).getTime() : Number.NaN;
                const nextRefreshAt = Number.isFinite(refreshAt) ? refreshAt : expiresAt;
                const delay = Number.isFinite(nextRefreshAt) ? Math.max(10_000, nextRefreshAt - Date.now()) : 4 * 60_000;
                timers.push(setTimeout(() => void refreshRemote(index, storageKey), delay));
            } catch {
                if (!active) return;
                setFailedByKey((current) => (current[storageKey] ? current : { ...current, [storageKey]: true }));
                timers.push(setTimeout(() => void refreshRemote(index, storageKey), 60_000));
            }
        };
        if (!resultStorageKeys.length) {
            return () => {
                active = false;
            };
        }
        // 历史记录只把 URL 当作短期 hint；真正恢复依赖稳定 storageKey，展示 URL 由访问缓存按需续签。
        const resolver = item.mode === "video" ? resolveMediaUrl : resolveImageUrl;
        void Promise.all(
            resultStorageKeys.map(async (storageKey, index) => {
                if (resourceIdFromStorageKey(storageKey)) {
                    await refreshRemote(index, storageKey);
                    return;
                }
                const url = await resolver(storageKey, storedResultUrls[index] || "");
                updateResultUrl(storageKey, url);
            }),
        ).catch(() => {
            // 保留当前页面已有的 URL hint；若已过期，页面会走明确的媒体空态而不是回退到平台正文代理。
        });
        return () => {
            active = false;
            timers.forEach((timer) => clearTimeout(timer));
        };
    }, [item.id, item.mode, resultStorageKeys.join("|"), storedResultUrls.join("|")]);

    const isVideo = item.mode === "video";
    // 每个结果的加载状态与重试次数按 storageKey 记录；重试会换一个元素重新请求，并强制续签访问地址。
    const [mediaStates, setMediaStates] = useState<Record<string, "loaded" | "error">>({});
    const [mediaAttempts, setMediaAttempts] = useState<Record<string, number>>({});
    const [naturalRatios, setNaturalRatios] = useState<Record<string, number>>({});
    const markResultMedia = (key: string, state: "loaded" | "error") => setMediaStates((current) => (current[key] === state ? current : { ...current, [key]: state }));
    const retryResultMedia = (key: string) => {
        setMediaStates(({ [key]: _failed, ...rest }) => rest);
        setMediaAttempts((current) => ({ ...current, [key]: (current[key] || 0) + 1 }));
        if (!resourceIdFromStorageKey(key)) return;
        void getResourceAccess(key, "display", "original", "", { forceRefresh: true })
            .then((access) => setResolvedByKey((current) => ({ ...current, [key]: resolveResourceAccessURL(access.url) })))
            .catch(() => markResultMedia(key, "error"));
    };
    const fallbackRatio = creationAspectRatioValue(creationMediaAspectRatio(item.settings?.ratio, item.mode || "image"));
    const { entries: resultEntries, resolving } = creationResultEntries({ storageKeys: resultStorageKeys, storedUrls: storedResultUrls, resolvedByKey, failedByKey, isVideo, isRemoteKey: (storageKey) => Boolean(resourceIdFromStorageKey(storageKey)) });
    const alignedResultUrls = resultStorageKeys.length ? resultStorageKeys.map((storageKey) => resultEntries.find((entry) => entry.key === storageKey)?.url || "") : resultEntries.map((entry) => entry.url);
    const displayResultUrls = resultEntries.map((entry) => entry.url);
    const resultAssetIds = alignedResultUrls.length || resultStorageKeys.length ? creationResultAssetIds(assets, { messageId: item.id, taskIds: item.taskIds || [], resultUrls: alignedResultUrls, resultStorageKeys }) : [];
    const expectedResultCount = resultStorageKeys.length || alignedResultUrls.length;
    const canContinueWithResults = expectedResultCount > 0 && resultAssetIds.length === expectedResultCount;
    if (item.status === "pending") return <CreationMediaPending item={item} refreshing={refreshingResult} onRefresh={onRefreshResult} onRetry={onRetryFailure} />;
    if ((item.status === "error" || item.status === "cancelled") && !expectedResultCount) return <CreationMediaFailure item={item} refreshing={refreshingResult} onRefresh={onRefreshResult} onRecoverMedia={onRecoverMedia} onRetry={onRetryFailure} />;
    // 远端结果首次解析中不显示空态，避免先闪「没有返回可预览结果」再出现结果。
    if (!expectedResultCount || (!displayResultUrls.length && !resolving))
        return (
            <CreationMediaNotice
                tone="neutral"
                icon={ImageOff}
                title={translateStudio("studioCopy.s741259f4a508")}
                description={item.taskIds?.length ? translateStudio("studioCopy.sf43ab1186efb") : translateStudio("studioCopy.sf3900ab40766")}
                actions={
                    item.taskIds?.length ? (
                        <>
                            <CreationNoticeButton primary icon={RefreshCw} busy={refreshingResult} busyLabel={translateStudio("studioCopy.s21720d0b10c0")} onClick={onRefreshResult}>
                                {translateStudio("studioCopy.s76f94fc9d4f9")}
                            </CreationNoticeButton>
                            <CreationNoticeButton icon={RotateCcw} onClick={onRetryFailure}>
                                {translateStudio("studioCopy.s3221a042ea36")}
                            </CreationNoticeButton>
                        </>
                    ) : (
                        <CreationNoticeButton primary icon={RotateCcw} onClick={onRetryFailure}>
                            {translateStudio("studioCopy.s3221a042ea36")}
                        </CreationNoticeButton>
                    )
                }
            />
        );
    const videoKey = resultEntries[0]?.key || resultStorageKeys[0] || "video";
    const videoState = displayResultUrls[0] ? mediaStates[videoKey] || "loading" : "loading";
    // 远端地址还在解析的结果位先按同样尺寸占位，不让结果区塌成一行操作按钮。
    const pendingImageKeys = !isVideo && resolving ? resultStorageKeys.filter((storageKey) => !resultEntries.some((entry) => entry.key === storageKey)) : [];
    return (
        <div className="creation-media-result">
            {isVideo ? (
                <button
                    type="button"
                    className="creation-video-result"
                    data-media-state={videoState}
                    onClick={() => {
                        if (videoState === "error") return retryResultMedia(videoKey);
                        if (!displayResultUrls[0]) return;
                        setPreviewType("video");
                        setPreviewUrl(displayResultUrls[0]);
                    }}
                    aria-label={videoState === "error" ? translateStudio("studioCopy.s7c4dab832b9e") : translateStudio("studioCopy.sd0ef9c6b7e56")}
                >
                    {displayResultUrls[0] ? (
                        <video key={`${videoKey}:${mediaAttempts[videoKey] || 0}`} muted preload="metadata" src={displayResultUrls[0]} onLoadedMetadata={() => markResultMedia(videoKey, "loaded")} onError={() => markResultMedia(videoKey, "error")} />
                    ) : null}
                    {videoState === "error" ? <CreationResultMediaError label={translateStudio("studioCopy.s0376fd121ac3")} /> : null}
                    <span>
                        <Maximize2 />
                        {translateStudio("studioCopy.s1ccff0a824fb")}
                    </span>
                </button>
            ) : (
                <div className="creation-image-result-grid">
                    {resultEntries.map(({ key, url }) => (
                        <button
                            key={key}
                            type="button"
                            className="creation-image-result"
                            data-media-state={mediaStates[key] || "loading"}
                            style={creationResultTileStyle(naturalRatios[key] || creationResultAssetRatio(assets, key) || fallbackRatio)}
                            onClick={() => {
                                if (mediaStates[key] === "error") return retryResultMedia(key);
                                if (mediaStates[key] !== "loaded") return;
                                setPreviewType("image");
                                setPreviewUrl(url);
                            }}
                            aria-label={mediaStates[key] === "error" ? translateStudio("studioCopy.s12aae5b3d23f") : mediaStates[key] === "loaded" ? translateStudio("studioCopy.sfa1f7690a997") : translateStudio("canvasB.imagePreview.loadingLabel")}
                            aria-busy={mediaStates[key] === "loaded" || mediaStates[key] === "error" ? undefined : true}
                        >
                            <img
                                key={`${key}:${mediaAttempts[key] || 0}`}
                                src={url}
                                alt={translateStudio("library.tasks.detail.generated")}
                                draggable={mediaStates[key] === "loaded"}
                                onDragStart={(event) => {
                                    if (mediaStates[key] !== "loaded") {
                                        event.preventDefault();
                                        return;
                                    }
                                    event.dataTransfer.effectAllowed = "copy";
                                    event.dataTransfer.setData(CREATION_IMAGE_DRAG_TYPE, JSON.stringify({ messageId: item.id, resultKey: key }));
                                }}
                                decoding="async"
                                onLoad={(event) => {
                                    const { naturalWidth, naturalHeight } = event.currentTarget;
                                    if (naturalWidth > 0 && naturalHeight > 0) setNaturalRatios((current) => (current[key] === naturalWidth / naturalHeight ? current : { ...current, [key]: naturalWidth / naturalHeight }));
                                    markResultMedia(key, "loaded");
                                }}
                                onError={() => markResultMedia(key, "error")}
                            />
                            {mediaStates[key] === "error" ? <CreationResultMediaError label={translateStudio("studioCopy.sd555472b8c75")} /> : null}
                            <span>
                                <Maximize2 />
                            </span>
                        </button>
                    ))}
                    {pendingImageKeys.map((storageKey) => (
                        <i key={`pending:${storageKey}`} className="creation-image-result" data-media-state="loading" style={creationResultTileStyle(creationResultAssetRatio(assets, storageKey) || fallbackRatio)} aria-hidden="true" />
                    ))}
                </div>
            )}
            <div className="creation-media-actions">
                <span>{isVideo ? translateStudio("studioCopy.s72a0690d7464") : translateStudio("studioCopy.s89d158795f8c", { p0: displayResultUrls.length })}</span>
                <Button type="link" size="small" loading={openingCanvas} disabled={!canContinueWithResults} title={canContinueWithResults ? undefined : translateStudio("studioCopy.sd15074630e63")} onClick={() => onContinueCanvas(resultAssetIds)}>
                    {translateStudio("studioCopy.s675d68135324")}
                </Button>
                {!hallTeam &&
                    resultEntries.map(({ key }, i) => {
                        const id = resourceIdFromStorageKey(key) || resourceIdFromMediaUrl(key);
                        return id ? (
                            <Button type="link" size="small" key={key} onClick={() => setPublishId(id)}>
                                {hallLabel()}
                                {resultEntries.length > 1 ? " " + (i + 1) : ""}
                            </Button>
                        ) : null;
                    })}
                {publishId && <HallPublish source={{ source: "resource", id: publishId }} onClose={() => setPublishId("")} />}
                {displayResultUrls.map((url, index) => (
                    <a key={`download-${index}`} href={url} download>
                        {displayResultUrls.length > 1 ? (
                            translateStudio("studioCopy.s805412ec91aa", { p0: index + 1 })
                        ) : (
                            <>
                                <Download />
                                {translateStudio("canvasA.assetView.download")}
                            </>
                        )}
                    </a>
                ))}
            </div>
            <CreationMediaPreviewModal url={previewUrl} type={previewType} onClose={() => setPreviewUrl("")} />
        </div>
    );
}

/**
 * 生成中卡片：按最终画面比例占位，标题跟随真实任务阶段（排队 / 生成 / 保存 / 载入），
 * 底部三段进度与耗时；页面与任务连接中断时给出“立即刷新”，不把等待中断说成失败。
 */
export function CreationMediaPending({ item, refreshing, onRefresh, onRetry }: { item: CreationMessage; refreshing: boolean; onRefresh: () => void; onRetry: () => void }) {
    const mode: CreationMode = item.mode || "image";
    const kind = mode === "video" ? "video" : "image";
    const phase: GenerationPhase = item.taskIds?.length ? generationTaskPhase({ status: item.generationStatus || "running", stage: item.generationStage, mediaStage: item.generationMediaStage }) : "submitting";
    const uncertain = phase === "uncertain";
    const progress =
        item.taskIds?.length &&
        typeof item.generationProgress === "number" &&
        generationTaskShowsProgress({ status: item.generationStatus || "running", stage: item.generationStage, mediaStage: item.generationMediaStage, progress: item.generationProgress })
            ? item.generationProgress
            : null;
    const elapsed = useTaskElapsed(item.createdAt);
    const hint = generationPhaseHint(phase, kind, item.generationStage);
    const aspectRatio = creationMediaAspectRatio(item.settings?.ratio, mode);
    const specs = creationPendingSpecs(item);
    const Icon = mode === "video" ? Film : ImageIcon;
    return (
        <div
            className={`creation-media-pending is-${mode}`}
            data-phase={phase}
            data-saving={phase === "saving" ? generationTaskSavingState(item.generationStage) : undefined}
            data-sync={item.syncInterrupted ? "interrupted" : undefined}
            style={{ aspectRatio, "--creation-media-ratio": creationAspectRatioValue(aspectRatio) } as CSSProperties}
        >
            <span className="creation-media-pending-surface" aria-hidden="true" />
            {specs ? (
                <span className="creation-media-pending-spec">
                    <Icon aria-hidden="true" />
                    {specs}
                </span>
            ) : null}
            <span className="creation-media-pending-body">
                <span className="creation-media-pending-title" role="status">
                    {generationPhaseLabel(phase, kind, item.generationStage)}
                </span>
                <span className="creation-media-pending-meta">{[progress !== null ? `${progress}%` : "", item.createdAt ? translateStudio("studioCopy.s393efb39f753", { p0: elapsed }) : ""].filter(Boolean).join(" · ")}</span>
                {hint ? <span className="creation-media-pending-hint">{hint}</span> : null}
            </span>
            <span className="creation-media-pending-foot">
                {item.syncInterrupted ? <CreationSyncNotice refreshing={refreshing} onRefresh={onRefresh} onRetry={onRetry} /> : uncertain ? null : <GenerationPhaseSteps step={generationPhaseStep(phase)} progress={progress} />}
            </span>
        </div>
    );
}

function creationAspectRatioValue(aspectRatio: string) {
    const [width, height] = aspectRatio.split("/").map((value) => Number(value.trim()));
    return width > 0 && height > 0 ? width / height : 1;
}

export function creationResultAssetRatio(assets: Asset[], storageKey: string) {
    const asset = assets.find((candidate): candidate is ImageAsset | VideoAsset => (candidate.kind === "image" || candidate.kind === "video") && candidate.data.storageKey === storageKey);
    return asset && asset.data.width > 0 && asset.data.height > 0 ? asset.data.width / asset.data.height : undefined;
}

// 结果图块按真实比例预留宽高：已知素材尺寸优先，其次生成时选的画面比例；竖图按最大高度收窄宽度。
function creationResultTileStyle(ratio: number): CSSProperties {
    return { aspectRatio: String(ratio), "--creation-result-ratio": ratio } as CSSProperties;
}

function CreationResultMediaError({ label }: { label: string }) {
    return (
        <em className="creation-result-media-error">
            <ImageOff aria-hidden="true" />
            {label}
        </em>
    );
}

function creationPendingSpecs(item: CreationMessage) {
    const settings = item.settings;
    if (!settings) return "";
    const ratio = settings.ratio && settings.ratio.toLowerCase() !== "auto" ? settings.ratio : "";
    if (item.mode === "video") return [ratio, settings.seconds ? translateStudio("studioCopy.s6b820b047c58", { p0: settings.seconds }) : "", settings.videoQuality ? `${settings.videoQuality.replace(/p$/i, "")}P` : ""].filter(Boolean).join(" · ");
    const count = Number(settings.count) || 1;
    return [ratio, count > 1 ? translateStudio("studioCopy.se763e9d694e1", { p0: count }) : ""].filter(Boolean).join(" · ");
}

/**
 * 失败卡片按“下一步该做什么”分四类：
 * 作品可能已生成（页面没拿到结果）→ 重新获取；作品已生成但保存失败 → 重新保存；
 * 上游网关超时等费用不确定的失败 → 先核对再决定；后端确认失败 → 重新生成。
 */
function CreationMediaFailure({ item, refreshing, onRefresh, onRecoverMedia, onRetry }: { item: CreationMessage; refreshing: boolean; onRefresh: () => void; onRecoverMedia: () => void; onRetry: () => void }) {
    const reason = generationErrorMessage(item.error || translateStudio("studioCopy.s470f92db3d64"));
    if (item.status === "cancelled") {
        return (
            <CreationMediaNotice
                tone="neutral"
                icon={CircleStop}
                title={translateStudio("studioCopy.s47269f0d9084")}
                description={item.content && item.content !== "已停止" ? item.content : translateStudio("studioCopy.s05c2ce1dc217")}
                actions={
                    <CreationNoticeButton icon={RotateCcw} onClick={onRetry}>
                        {translateStudio("studioCopy.s3221a042ea36")}
                    </CreationNoticeButton>
                }
            />
        );
    }
    if (creationMessageNeedsResultSync(item)) {
        return (
            <CreationMediaNotice
                tone="warning"
                icon={CloudOff}
                title={translateStudio("studioCopy.s514fb033dac6")}
                description={translateStudio("studioCopy.s5c00b4c61764")}
                detail={reason ? translateStudio("studioCopy.sb5dd54a3e229", { p0: reason }) : undefined}
                actions={
                    <>
                        <CreationNoticeButton primary icon={RefreshCw} busy={refreshing} busyLabel={translateStudio("studioCopy.s21720d0b10c0")} onClick={onRefresh}>
                            {translateStudio("studioCopy.s76f94fc9d4f9")}
                        </CreationNoticeButton>
                        <CreationNoticeButton icon={RotateCcw} onClick={onRetry}>
                            {translateStudio("studioCopy.s3221a042ea36")}
                        </CreationNoticeButton>
                    </>
                }
            />
        );
    }
    if (item.mediaRecoverable) {
        return (
            <CreationMediaNotice
                tone="warning"
                icon={AlertTriangle}
                title={translateStudio("studioCopy.s57c925f72601")}
                description={translateStudio("studioCopy.s5a226b7b8649")}
                detail={reason ? translateStudio("studioCopy.sb5dd54a3e229", { p0: reason }) : undefined}
                actions={
                    <>
                        <CreationNoticeButton primary icon={RefreshCw} busy={refreshing} busyLabel={translateStudio("studioCopy.s570d60206779")} onClick={onRecoverMedia}>
                            {translateStudio("studioCopy.se188062da724")}
                        </CreationNoticeButton>
                        <CreationNoticeButton icon={RotateCcw} onClick={onRetry}>
                            {translateStudio("studioCopy.s3221a042ea36")}
                        </CreationNoticeButton>
                    </>
                }
            />
        );
    }
    // 524 这类失败是同步请求被网关截断：上游可能仍在出图并计费，原任务也没有可回查的上游任务 ID。
    // 不能像普通失败一样把“重新生成”放在主按钮，否则一次超时会被点成两笔费用。
    if (isGenerationCostUncertainError(item.error)) {
        return (
            <CreationMediaNotice
                tone="warning"
                icon={AlertTriangle}
                title={translateStudio("studioCopy.s12852fd27e2d")}
                description={translateStudio("studioCopy.sbe0f28ffbb38")}
                detail={reason ? translateStudio("studioCopy.sb5dd54a3e229", { p0: reason }) : undefined}
                actions={
                    <CreationNoticeButton icon={RotateCcw} onClick={onRetry}>
                        {translateStudio("studioCopy.s3221a042ea36")}
                    </CreationNoticeButton>
                }
            />
        );
    }
    const started = Boolean(item.taskIds?.length);
    return (
        <CreationMediaNotice
            tone="error"
            icon={AlertCircle}
            title={started ? translateStudio("studioCopy.s470f92db3d64") : translateStudio("studioCopy.saf38ebd72bdb")}
            description={reason}
            actions={
                <CreationNoticeButton primary icon={RotateCcw} onClick={onRetry}>
                    {started ? translateStudio("studioCopy.s3221a042ea36") : translateStudio("studioCopy.s1532ca4d4634")}
                </CreationNoticeButton>
            }
        />
    );
}

function CreationMediaNotice({ tone, icon: Icon, title, description, detail, actions }: { tone: "warning" | "error" | "neutral"; icon: LucideIcon; title: string; description: string; detail?: string; actions: ReactNode }) {
    return (
        <div className={`creation-media-notice is-${tone}`}>
            <span className="creation-media-notice-icon" aria-hidden="true">
                <Icon />
            </span>
            <div className="creation-media-notice-copy">
                <strong>{title}</strong>
                <p>{description}</p>
                {detail ? <small>{detail}</small> : null}
            </div>
            <div className="creation-media-notice-actions">{actions}</div>
        </div>
    );
}

function CreationNoticeButton({ primary = false, icon: Icon, busy = false, busyLabel, onClick, children }: { primary?: boolean; icon: LucideIcon; busy?: boolean; busyLabel?: string; onClick: () => void; children: ReactNode }) {
    return (
        <button type="button" className={primary ? "is-primary" : undefined} onClick={onClick} disabled={busy} aria-busy={busy || undefined}>
            <Icon aria-hidden="true" className={busy ? "animate-spin" : undefined} />
            {busy && busyLabel ? busyLabel : children}
        </button>
    );
}

export function CreationMessageReferences({ references }: { references: CreationReference[] }) {
    return (
        <div className="creation-user-message-references" aria-label={translateStudio("studioCopy.s67c44cead963")}>
            {references.map((reference) => {
                const Icon = reference.kind === "skill" ? Blocks : reference.kind === "image" ? ImageIcon : reference.kind === "video" ? Film : reference.kind === "audio" ? Music2 : FileText;
                const imageUrl = reference.kind === "image" ? resolveResourceUrl(reference.storageKey, reference.previewUrl) : reference.previewUrl;
                return (
                    <span key={reference.id} className="creation-user-message-reference">
                        {imageUrl && reference.kind === "video" ? (
                            <CreationSignedVideo storageKey={reference.storageKey} src={imageUrl} muted playsInline preload="metadata" aria-label={reference.label} />
                        ) : imageUrl && reference.kind === "image" ? (
                            <CachedResourceImage storageKey={reference.storageKey} src={imageUrl} alt="" loading="lazy" decoding="async" />
                        ) : (
                            <Icon />
                        )}
                        <span>{reference.label}</span>
                    </span>
                );
            })}
        </div>
    );
}

function CreationSignedVideo({ storageKey, src = "", ...props }: Omit<VideoHTMLAttributes<HTMLVideoElement>, "src"> & { storageKey?: string; src?: string }) {
    const resourceId = resourceIdFromStorageKey(storageKey);
    const [resolvedSrc, setResolvedSrc] = useState(resourceId ? "" : src);

    useEffect(() => {
        if (!storageKey || !resourceId) {
            setResolvedSrc(src);
            return;
        }
        let cancelled = false;
        void getResourceAccess(storageKey, "display", "playback")
            .then((access) => {
                if (!cancelled) setResolvedSrc(resolveResourceAccessURL(access.url) || src);
            })
            .catch(() => {
                if (!cancelled) setResolvedSrc(src);
            });
        return () => {
            cancelled = true;
        };
    }, [storageKey, resourceId, src]);

    const effectiveSrc = resolvedSrc || (!resourceId ? src : "");
    return <video {...props} src={effectiveSrc || undefined} />;
}

export function CreationMediaPreviewModal({ url, storageKey, type, onClose }: { url: string; storageKey?: string; type: "image" | "video"; onClose: () => void }) {
    if (type === "image") return <CanvasImagePreview storageKey={storageKey} src={url} alt={translateStudio("studioCopy.se1ba9b6ac773")} onClose={onClose} />;

    return (
        <AppModal flush open={Boolean(url)} title={null} footer={null} centered destroyOnHidden width="min(1160px, calc(100vw - 32px))" onCancel={onClose} className="creation-media-preview-modal">
            {url || storageKey ? <CreationSignedVideo controls autoPlay className="creation-media-preview-video" storageKey={storageKey} src={url} /> : null}
        </AppModal>
    );
}

export function CreationAttachmentThumbnail({ item, onPreview, onRemove }: { item: CreationAttachment; onPreview: (type: "image" | "video", url: string, storageKey?: string) => void; onRemove: (id: string) => void }) {
    const kind = creationAttachmentKind(item);
    const previewable = kind === "image" || kind === "video";
    const url = (kind === "video" ? item.url : item.previewUrl) || "";
    const imageUrl = kind === "image" ? resolveResourceUrl(item.storageKey, item.previewUrl) : "";
    const previewUrl = kind === "image" ? imageUrl : url;
    const content =
        kind === "video" ? (
            <CreationSignedVideo storageKey={item.storageKey} src={item.url} poster={item.previewUrl !== item.url ? item.previewUrl : undefined} muted playsInline preload="metadata" aria-label={item.name} />
        ) : kind === "image" ? (
            <CachedResourceImage
                storageKey={item.storageKey}
                src={imageUrl}
                alt={item.name}
                loading="lazy"
                decoding="async"
                fallback={
                    <span className="creation-chat-file-icon">
                        <ImageIcon />
                    </span>
                }
            />
        ) : (
            <span className="creation-chat-file-icon">
                {kind === "audio" ? <Music2 /> : <FileText />}
                <em>{item.name}</em>
            </span>
        );
    return (
        <div className="creation-reference-card-content">
            {previewable ? (
                <button
                    type="button"
                    className="creation-reference-card-preview"
                    onClick={() => onPreview(kind === "video" ? "video" : "image", previewUrl, item.storageKey)}
                    aria-label={translateStudio("studioCopy.sadef3d2b71a3", { p0: item.name })}
                    disabled={!previewUrl}
                >
                    {content}
                    <span aria-hidden="true">
                        <Maximize2 />
                    </span>
                </button>
            ) : (
                <div className="creation-reference-card-preview is-file" aria-label={item.name}>
                    {content}
                </div>
            )}
            <button
                type="button"
                className="creation-reference-card-remove"
                onPointerDownCapture={(event) => event.stopPropagation()}
                onMouseDownCapture={(event) => event.stopPropagation()}
                onClick={(event) => {
                    event.stopPropagation();
                    onRemove(item.id);
                }}
                aria-label={translateStudio("studioCopy.sa02d3171f7fe", { p0: item.name })}
            >
                <X />
            </button>
        </div>
    );
}

export type CreationThinking = { title: string; hint: string; steps: string[]; activity: string };

export function thinkingFor(mode: CreationMode, brandName: string): CreationThinking {
    if (mode === "image")
        return {
            title: translateStudio("studioCopy.s03abb0729638"),
            hint: translateStudio("studioCopy.s60832f6b9051", { p0: brandName }),
            steps: [translateStudio("studioCopy.s7254d1e02f66"), translateStudio("studioCopy.s168be21ee6cb"), translateStudio("studioCopy.sc656c52e55d3")],
            activity: translateStudio("studioCopy.s055f27e5a790"),
        };
    if (mode === "text")
        return {
            title: translateStudio("studioCopy.sf7a6ddc5f04c"),
            hint: translateStudio("studioCopy.s11dad1db6ca6", { p0: brandName }),
            steps: [translateStudio("studioCopy.s8041114f07a3"), translateStudio("studioCopy.s64227e50a7df"), translateStudio("studioCopy.s9a3583d10d43")],
            activity: translateStudio("studioCopy.safa8afb417ee"),
        };
    return {
        title: translateStudio("studioCopy.s3143fa57fb8a"),
        hint: translateStudio("studioCopy.s9e0eca9409fe", { p0: brandName }),
        steps: [translateStudio("studioCopy.s1c5b4a6737a1"), translateStudio("studioCopy.s37c3f6ce3cfd"), translateStudio("studioCopy.s52d2c303aef7"), translateStudio("studioCopy.sdc3c534bf211")],
        activity: translateStudio("studioCopy.s054845f3e047"),
    };
}

export function formatMessageTime(value: string) {
    const timestamp = new Date(value).getTime();
    return Number.isFinite(timestamp) ? conversationTimeFormatter.format(timestamp) : "";
}
