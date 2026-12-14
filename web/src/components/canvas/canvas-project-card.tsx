import { translate as translateStudio } from "@/i18n";
import { workspacePath } from "@/lib/workspace-routes";
import { Check, Clapperboard, CloudUpload, Download, FileText, Frame, Image as ImageIcon, MoreHorizontal, Music2, Pencil, Play, Plus, Settings2, SquareDashed, Trash2, Video, X, Blocks } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { App, Dropdown, Input } from "antd";

import { useCanvasStore, type CanvasProject } from "@/stores/canvas/use-canvas-store";
import { useCanvasUiStore } from "@/stores/canvas/use-canvas-ui-store";
import { exportCanvasProjects } from "@/lib/canvas/canvas-export";
import { CanvasNodeType, type CanvasNodeData } from "@/types/canvas";
import { resourceFileUrl, resourceIdFromStorageKey } from "@/services/api/resources";
import { resolveBackendApiUrl } from "@/stores/use-config-store";
import { CachedResourceImage } from "@/components/cached-resource-image";
import { MediaPlaceholder } from "@/components/ui/product/media-placeholder";
import { cn } from "@/lib/utils";
import { useSyncProgressStore } from "@/stores/use-sync-progress-store";
import { resolveMediaUrl } from "@/services/file-storage";
import { hasRemoteUserDataSyncSession, loadCanvasProjectForEditing, saveRemoteUserDataNow } from "@/services/user-data-sync";
import { RelativeTime } from "@/components/ui/product/relative-time";

type ProjectPreviewMedia = { node: CanvasNodeData; url: string; storageKey?: string };
const projectPreviewMediaCache = new WeakMap<CanvasNodeData[], { first?: ProjectPreviewMedia; latest?: ProjectPreviewMedia }>();

export function CanvasCreateCard({ disabled, onClick }: { disabled?: boolean; onClick: () => void }) {
    return (
        <button type="button" className="app-canvas-create-card" disabled={disabled} onClick={onClick}>
            <span className="app-canvas-create-preview">
                <Plus className="app-canvas-create-icon" />
            </span>
            <span className="app-canvas-create-title">{translateStudio("studioCopy.s37a11f07f5c8")}</span>
            <span className="app-canvas-create-meta">{translateStudio("studioCopy.s75896491ecdb")}</span>
        </button>
    );
}

export function CanvasProjectCard({ project, projectName, variant = "library", readOnly = false, footer }: { project: CanvasProject; projectName?: string; variant?: "library" | "recent"; readOnly?: boolean; footer?: ReactNode }) {
    const { message } = App.useApp();
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const renameProject = useCanvasStore((state) => state.renameProject);
    const selectedIds = useCanvasUiStore((state) => state.selectedProjectIds);
    const editingId = useCanvasUiStore((state) => state.editingProjectId);
    const editingTitle = useCanvasUiStore((state) => state.editingProjectTitle);
    const startEditing = useCanvasUiStore((state) => state.startEditingProject);
    const setEditingTitle = useCanvasUiStore((state) => state.setEditingProjectTitle);
    const stopEditing = useCanvasUiStore((state) => state.stopEditingProject);
    const toggleSelected = useCanvasUiStore((state) => state.toggleSelectedProjectId);
    const setDeleteIds = useCanvasUiStore((state) => state.setDeleteProjectIds);
    const editing = editingId === project.id;
    const selected = selectedIds.includes(project.id);
    const open = () => navigate(workspacePath(`/canvas/${project.id}${searchParams.size ? `?${searchParams}` : ""}`));
    const saveTitle = async () => {
        stopEditing();
        if (!hasRemoteUserDataSyncSession()) {
            renameProject(project.id, editingTitle);
            return;
        }
        try {
            await loadCanvasProjectForEditing(project.id);
            renameProject(project.id, editingTitle);
            await saveRemoteUserDataNow(project.id);
        } catch (error) {
            message.error(error instanceof Error ? error.message : translateStudio("studioCopy.se367f53aeadf"));
        }
    };

    const compact = variant === "recent";
    return (
        <article className={cn("app-canvas-project-card group h-full cursor-pointer", compact ? "is-recent" : "is-library", selected && "is-selected")} onClick={() => (!editing || readOnly) && open()}>
            <div className="app-canvas-project-preview relative">
                <button
                    type="button"
                    className={cn("canvas-project-preview-button block w-full overflow-hidden text-left", compact ? "aspect-[16/10]" : "aspect-video")}
                    onClick={(event) => {
                        event.stopPropagation();
                        open();
                    }}
                >
                    <ProjectPreview project={project} />
                </button>
                {!compact && !readOnly ? (
                    <span className={`canvas-project-select ${selected ? "is-visible" : ""}`} onClick={(event) => event.stopPropagation()}>
                        <input
                            type="checkbox"
                            checked={selected}
                            onChange={(event) => toggleSelected(project.id, event.target.checked)}
                            className="app-canvas-project-checkbox"
                            aria-label={translateStudio("studioCopy.s12884b960002", { p0: project.title })}
                        />
                    </span>
                ) : null}
                <div className="canvas-project-cover-meta" aria-hidden="true">
                    <span className="canvas-project-node-count">
                        {project.nodes.length}
                        {translateStudio("studioCopy.s2410d860f093")}
                    </span>
                </div>
            </div>

            <div className={cn("app-canvas-project-body", compact ? "is-compact" : "")}>
                <div className="canvas-project-heading-row">
                    {editing && !readOnly ? (
                        <Input
                            className="canvas-project-title-input"
                            value={editingTitle}
                            onClick={(event) => event.stopPropagation()}
                            onChange={(event) => setEditingTitle(event.target.value)}
                            onKeyDown={(event) => event.key === "Enter" && saveTitle()}
                            autoFocus
                        />
                    ) : (
                        <button
                            type="button"
                            className="canvas-project-title-button"
                            onClick={(event) => {
                                event.stopPropagation();
                                open();
                            }}
                        >
                            <h2>{project.title}</h2>
                        </button>
                    )}
                    {editing && !readOnly ? (
                        <div className="canvas-project-actions" onClick={(event) => event.stopPropagation()}>
                            <button type="button" onClick={saveTitle} aria-label={translateStudio("studioCopy.sa759dd2529f1")}>
                                <Check className="size-3.5" />
                            </button>
                            <button type="button" onClick={stopEditing} aria-label={translateStudio("studioCopy.se3d4c9787ab0")}>
                                <X className="size-3.5" />
                            </button>
                        </div>
                    ) : !readOnly ? (
                        <div className="canvas-project-actions" onClick={(event) => event.stopPropagation()}>
                            <button type="button" onClick={() => startEditing(project.id, project.title)} aria-label={translateStudio("studioCopy.s858ebd184a6f", { p0: project.title })} title={translateStudio("studioCopy.s0d0cbac2eee5")}>
                                <Pencil className="size-3.5" />
                            </button>
                            <Dropdown
                                trigger={["click"]}
                                menu={{
                                    onClick: ({ domEvent }) => domEvent.stopPropagation(),
                                    items: [
                                        {
                                            key: "export",
                                            icon: <Download className="size-3.5" />,
                                            label: translateStudio("studioCopy.sc6376bb6fade"),
                                            onClick: () => void exportCanvasProjects([project], project.title || translateStudio("studioCopy.s3906276fd1bd")),
                                        },
                                        { type: "divider" },
                                        { key: "delete", danger: true, icon: <Trash2 className="size-3.5" />, label: translateStudio("studioCopy.s2f9daa828907"), onClick: () => setDeleteIds([project.id]) },
                                    ],
                                }}
                            >
                                <button type="button" aria-label={translateStudio("studioCopy.s84df0214896f", { p0: project.title })} title={translateStudio("studioCopy.s9f07d2ce4115")}>
                                    <MoreHorizontal className="size-4" />
                                </button>
                            </Dropdown>
                        </div>
                    ) : null}
                </div>
                <div className="canvas-project-stats">
                    <span>{projectName || translateStudio("studioCopy.se5bde6750622")}</span>
                    <span aria-hidden="true">·</span>
                    <RelativeTime value={project.updatedAt} suffix={translateStudio("studioCopy.s37090f456516")} />
                </div>
                {footer ? (
                    <div className="canvas-project-card-footer" onClick={(event) => event.stopPropagation()}>
                        {footer}
                    </div>
                ) : null}
            </div>
        </article>
    );
}

/**
 * quiet：内容库卡片用的安静占位。空白画布与仅视频画布共用同一张浅渐变底 + 42px 图标 tile，
 * 不再输出「空白画布 / 等待第一幕」文案；其他调用方保持原有占位。
 */
export function ProjectPreview({ project, preferLatestImage = false, quiet = false, mosaic = false }: { project: Pick<CanvasProject, "id" | "nodes">; preferLatestImage?: boolean; quiet?: boolean; mosaic?: boolean }) {
    const syncProgress = useSyncProgressStore((state) => state.syncingProjects[project.id]);
    const isSyncing = Boolean(syncProgress && (syncProgress.phase === "uploading" || syncProgress.phase === "saving"));
    const media = projectPreviewMedia(project.nodes, preferLatestImage);
    const mosaicItems = mosaic ? projectPreviewMediaList(project.nodes, 3, preferLatestImage) : [];
    const quietPlaceholder = (icon: ReactNode, kind: "empty" | "video") => (
        <div className="canvas-project-placeholder size-full" data-kind={kind}>
            <span className="canvas-project-placeholder-tile">{icon}</span>
        </div>
    );

    const content = mosaicItems.length ? (
        <div className="canvas-project-mosaic size-full" data-count={mosaicItems.length}>
            {mosaicItems.map((item, index) => (
                <span key={item.node.id || index} className="canvas-project-mosaic-cell">
                    <ProjectPreviewTile media={item} />
                </span>
            ))}
        </div>
    ) : quiet && media?.node.type === CanvasNodeType.Video ? (
        quietPlaceholder(<Video aria-hidden="true" />, "video")
    ) : quiet && !media && !project.nodes.length ? (
        quietPlaceholder(<SquareDashed aria-hidden="true" />, "empty")
    ) : media ? (
        <div className="canvas-project-media size-full">
            {media.node.type === CanvasNodeType.Video ? (
                <div className="canvas-project-video size-full">
                    <Video className="size-8" aria-label={media.node.title || translateStudio("studioCopy.s57a8022288b8")} />
                </div>
            ) : (
                <CachedResourceImage
                    storageKey={media.storageKey}
                    src={media.url}
                    alt={media.node.title || translateStudio("studioCopy.s601cd77d009c")}
                    loading="lazy"
                    decoding="async"
                    className="size-full min-h-0 object-cover"
                    fallback={<MediaPlaceholder failed />}
                    loadingFallback={<MediaPlaceholder label={translateStudio("studioCopy.s9aaf700e6490")} />}
                />
            )}
        </div>
    ) : !project.nodes.length ? (
        <div className="canvas-project-empty size-full">
            <Plus className="canvas-project-empty-icon" />
            <span>{translateStudio("studioCopy.s3a1a36d03856")}</span>
            <small>{translateStudio("studioCopy.s689b8bb8015e")}</small>
        </div>
    ) : (
        <div className="canvas-project-preview-canvas relative size-full overflow-hidden">
            {buildNodePreviewLayout(project.nodes.slice(0, 8)).map(({ node, style }) => {
                const presentation = getNodePresentation(node);
                return (
                    <span key={node.id} className="canvas-project-preview-node absolute flex min-w-0 items-center gap-2 overflow-hidden" style={style}>
                        <span className="canvas-project-preview-node-icon">{presentation.icon}</span>
                        <span className="canvas-project-preview-node-label">{node.title || presentation.label}</span>
                    </span>
                );
            })}
        </div>
    );

    return (
        <div className="relative size-full overflow-hidden">
            {content}
            {isSyncing && syncProgress ? (
                <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-stone-950/75 p-3 text-center backdrop-blur-sm transition-opacity duration-200 pointer-events-none select-none" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center gap-2 text-amber-400">
                        <CloudUpload className="size-4 animate-bounce" />
                        <span className="text-xs font-medium tracking-wide">{translateStudio("studioCopy.sbf27022aba70")}</span>
                    </div>
                    <div className="w-full max-w-[150px] space-y-1">
                        {syncProgress.total > 0 ? (
                            <>
                                <div className="flex items-center justify-between text-[var(--fs-label)] text-white/80">
                                    <span>{translateStudio("studioCopy.s0259303225a8")}</span>
                                    <span className="font-mono text-amber-300">
                                        {syncProgress.completed}/{syncProgress.total}
                                    </span>
                                </div>
                                <div className="h-1 w-full overflow-hidden rounded-full bg-white/20">
                                    <div
                                        className="h-full bg-gradient-to-r from-amber-400 to-orange-400 transition-all duration-200"
                                        style={{
                                            width: `${Math.max(8, Math.round((syncProgress.completed / syncProgress.total) * 100))}%`,
                                        }}
                                    />
                                </div>
                            </>
                        ) : (
                            <div className="text-[var(--fs-label)] text-white/80">{translateStudio("studioCopy.s8541c6ea2fff")}</div>
                        )}
                        <div className="text-[var(--fs-label)] text-white/60">{translateStudio("studioCopy.sf5186d421b98")}</div>
                    </div>
                </div>
            ) : null}
        </div>
    );
}

export function projectPreviewMedia(nodes: CanvasNodeData[], preferLatestImage = false) {
    let cached = projectPreviewMediaCache.get(nodes);
    if (!cached) {
        let firstMedia: ProjectPreviewMedia | undefined;
        let firstImage: ProjectPreviewMedia | undefined;
        let latestMedia: ProjectPreviewMedia | undefined;
        let latestImage: ProjectPreviewMedia | undefined;
        for (const node of nodes) {
            if (node.type !== CanvasNodeType.Image && node.type !== CanvasNodeType.Video) continue;
            const url = getNodeMediaUrl(node);
            if (!isPreviewUrl(url)) continue;
            const media = { node, url, storageKey: node.metadata?.storageKey };
            firstMedia ||= media;
            latestMedia = media;
            if (node.type === CanvasNodeType.Image) {
                firstImage ||= media;
                latestImage = media;
            }
        }
        cached = { first: firstImage || firstMedia, latest: latestImage || latestMedia };
        projectPreviewMediaCache.set(nodes, cached);
    }
    return preferLatestImage ? cached.latest : cached.first;
}

/** 封面拼图用：图片优先（视频首帧依赖浏览器解码，不稳定），同类型内按 preferLatest 决定先新后旧。 */
export function projectPreviewMediaList(nodes: CanvasNodeData[], limit: number, preferLatest = false) {
    const items: ProjectPreviewMedia[] = [];
    for (const node of nodes) {
        if (node.type !== CanvasNodeType.Image && node.type !== CanvasNodeType.Video) continue;
        const url = getNodeMediaUrl(node);
        if (isPreviewUrl(url)) items.push({ node, url, storageKey: node.metadata?.storageKey });
    }
    if (preferLatest) items.reverse();
    const images = items.filter((item) => item.node.type === CanvasNodeType.Image);
    const videos = items.filter((item) => item.node.type === CanvasNodeType.Video);
    return [...images, ...videos].slice(0, limit);
}

function ProjectPreviewTile({ media }: { media: ProjectPreviewMedia }) {
    if (media.node.type !== CanvasNodeType.Video) {
        return <CachedResourceImage storageKey={media.storageKey} src={media.url} variant="thumbnail" alt="" loading="lazy" decoding="async" fallback={<MediaPlaceholder failed />} loadingFallback={<span className="canvas-project-mosaic-loading" />} />;
    }
    return <ProjectPreviewVideoFrame media={media} />;
}

/** 视频封面：远程资源先换取授权播放地址，再只加载 metadata 并解码首帧。 */
function ProjectPreviewVideoFrame({ media }: { media: ProjectPreviewMedia }) {
    const identity = media.storageKey || media.url;
    const [resolved, setResolved] = useState<{ identity: string; url: string; failed: boolean }>({ identity: "", url: "", failed: false });
    const [failedIdentity, setFailedIdentity] = useState("");
    useEffect(() => {
        let cancelled = false;
        void resolveMediaUrl(media.storageKey, media.url, "playback")
            .catch(() => resolveMediaUrl(media.storageKey, media.url, "original"))
            .then((url) => {
                if (!cancelled) setResolved({ identity, url: url || "", failed: !url });
            })
            .catch(() => {
                if (!cancelled) setResolved({ identity, url: "", failed: true });
            });
        return () => {
            cancelled = true;
        };
    }, [identity, media.storageKey, media.url]);
    const current = resolved.identity === identity ? resolved : null;
    if (current?.failed || failedIdentity === identity) {
        return (
            <span className="canvas-project-placeholder size-full" data-kind="video">
                <span className="canvas-project-placeholder-tile">
                    <Video aria-hidden="true" />
                </span>
            </span>
        );
    }
    if (!current?.url) return <span className="canvas-project-mosaic-loading" />;
    return (
        <>
            <video
                src={current.url}
                muted
                playsInline
                preload="metadata"
                tabIndex={-1}
                aria-hidden="true"
                onLoadedMetadata={(event) => {
                    // 仅加载 metadata 时部分浏览器不绘制首帧；轻微 seek 强制解码一帧作为封面。
                    const video = event.currentTarget;
                    if (video.currentTime === 0 && Number.isFinite(video.duration) && video.duration > 0) video.currentTime = Math.min(0.001, video.duration);
                }}
                onError={() => setFailedIdentity(identity)}
            />
            <span className="canvas-project-mosaic-play" aria-hidden="true">
                <Play />
            </span>
        </>
    );
}

function getNodeMediaUrl(node: CanvasNodeData) {
    const resourceId = resourceIdFromStorageKey(node.metadata?.storageKey);
    if (resourceId) return resourceFileUrl(resourceId);
    return resolveBackendApiUrl(node.metadata?.previewContent || node.metadata?.content || "");
}

function buildNodePreviewLayout(nodes: CanvasNodeData[]) {
    const minX = Math.min(...nodes.map((node) => node.position.x));
    const minY = Math.min(...nodes.map((node) => node.position.y));
    const maxX = Math.max(...nodes.map((node) => node.position.x + node.width));
    const maxY = Math.max(...nodes.map((node) => node.position.y + node.height));
    const spanX = Math.max(maxX - minX, 1);
    const spanY = Math.max(maxY - minY, 1);
    return nodes.map((node) => {
        const left = 6 + ((node.position.x - minX) / spanX) * 70;
        const top = 8 + ((node.position.y - minY) / spanY) * 66;
        const width = Math.min(92 - left, Math.max(16, Math.min(38, (node.width / spanX) * 78)));
        const height = Math.min(94 - top, Math.max(13, Math.min(24, (node.height / spanY) * 72)));
        return { node, style: { left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` } };
    });
}

function getNodePresentation(node: CanvasNodeData) {
    switch (node.type) {
        case CanvasNodeType.Text:
            return { label: translateStudio("studioCopy.sdd81861811e5"), icon: <FileText className="size-3.5" /> };
        case CanvasNodeType.Script:
            return { label: translateStudio("studioCopy.s4b81fe4792ec"), icon: <Clapperboard className="size-3.5" /> };
        case CanvasNodeType.Image:
            return { label: translateStudio("studioCopy.sd24c10d37db0"), icon: <ImageIcon className="size-3.5" /> };
        case CanvasNodeType.Video:
            return { label: translateStudio("studioCopy.sc20f7618d330"), icon: <Video className="size-3.5" /> };
        case CanvasNodeType.Audio:
            return { label: translateStudio("studioCopy.s296c632ec857"), icon: <Music2 className="size-3.5" /> };
        case CanvasNodeType.Drawing:
            return { label: translateStudio("studioCopy.sae0faa3203a9"), icon: <Pencil className="size-3.5" /> };
        case CanvasNodeType.Frame:
            return { label: translateStudio("studioCopy.s165ef1ff9181"), icon: <Frame className="size-3.5" /> };
        case CanvasNodeType.Config:
            return { label: translateStudio("studioCopy.s6c8ceaa91eff"), icon: <Settings2 className="size-3.5" /> };
        default:
            return { label: translateStudio("studioCopy.s99aea2f9131a"), icon: <Blocks className="size-3.5" /> };
    }
}

function isPreviewUrl(value?: string) {
    return Boolean(value && /^(https?:|blob:|data:image\/|data:video\/|\/(?![\/\\]))/.test(value));
}

export function formatProjectTime(value: string) {
    const timestamp = new Date(value).getTime();
    if (!Number.isFinite(timestamp)) return translateStudio("studioCopy.sf9219fcf68ea");
    const elapsed = Math.max(0, Date.now() - timestamp);
    const minutes = Math.floor(elapsed / 60000);
    if (minutes < 1) return translateStudio("studioCopy.sf9219fcf68ea");
    if (minutes < 60) return translateStudio("studioCopy.s4a1569bcfe32", { p0: minutes });
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return translateStudio("studioCopy.s55794106bdae", { p0: hours });
    const days = Math.floor(hours / 24);
    if (days < 7) return translateStudio("studioCopy.s86fc968d9864", { p0: days });
    return new Date(value).toLocaleDateString("zh-CN", { month: "numeric", day: "numeric" }) + " 修改";
}
