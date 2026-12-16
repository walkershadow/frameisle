import { translate as translateStudio } from "@/i18n";
import { App, Button, Input } from "antd";
import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { Check, ImageOff, Maximize2, PersonStanding, Search, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { type InsertAssetPayload } from "@/components/canvas/asset-picker-modal";
import { WorkspaceErrorState, WorkspaceNoResultsState, WorkspaceState } from "@/components/layout/workspace-state";
import { SegmentedControl } from "@/components/ui/base/segmented-control";
import { AppModal } from "@/components/ui/product/app-modal";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { copyPoseLibraryItems, listPoseLibrary, poseLibraryFileUrl, POSE_LIBRARY_MAX_USE, type PoseLibraryFacet, type PoseLibraryItem, type PoseLibraryPose } from "@/services/api/pose-library";
import { resourceFileUrl, resourceStorageKey } from "@/services/api/resources";
import { useUserStore } from "@/stores/use-user-store";

import "./canvas-pose-library-modal.css";

const PAGE_SIZE = 24;
const ALL = "";
const SKELETON_CARDS = 12;

type Picked = { item: PoseLibraryItem; pose: PoseLibraryPose };

/**
 * 姿势库：浏览站点导入的姿势参考图，多选后复制成当前用户的资源并插入画布。
 * 图片来自本站数据目录，弹窗不访问任何第三方站点，也不展示素材来源。
 */
export function CanvasPoseLibraryModal({ open, onClose, onInsert, onGallery }: { open: boolean; onClose: () => void; onInsert: (payloads: InsertAssetPayload[]) => Promise<unknown>; onGallery?: () => void }) {
    const { message } = App.useApp();
    const isAdmin = useUserStore((state) => state.user?.role === "admin");
    const userId = useUserStore((state) => state.user?.id);
    const [keyword, setKeyword] = useState("");
    const [system, setSystem] = useState(ALL);
    const [category, setCategory] = useState(ALL);
    const [angle, setAngle] = useState(ALL);
    const [picked, setPicked] = useState<Map<string, Picked>>(() => new Map());
    const [shownAngles, setShownAngles] = useState<Record<string, string>>({});
    const [preview, setPreview] = useState<Picked | null>(null);
    const [inserting, setInserting] = useState(false);
    const debouncedKeyword = useDebouncedValue(keyword.trim(), 250);
    const bodyRef = useRef<HTMLDivElement>(null);
    const sentinelRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (open) return;
        setPicked(new Map());
        setPreview(null);
    }, [open]);

    const query = useInfiniteQuery({
        queryKey: ["pose-library", userId, debouncedKeyword, system, category, angle],
        initialPageParam: 1,
        queryFn: ({ pageParam, signal }) => listPoseLibrary({ keyword: debouncedKeyword || undefined, system: system || undefined, category: category || undefined, angle: angle || undefined, page: pageParam, pageSize: PAGE_SIZE }, signal),
        getNextPageParam: (last) => (last.page * last.pageSize < last.total ? last.page + 1 : undefined),
        // 切换筛选时保留上一屏内容与侧栏计数，避免整块闪成空白。
        placeholderData: keepPreviousData,
        enabled: open,
    });
    const firstPage = query.data?.pages[0];
    const poses = useMemo(() => query.data?.pages.flatMap((page) => page.poses) || [], [query.data]);
    const facets = firstPage?.facets;
    const systemTotal = facets?.systems.reduce((sum, item) => sum + item.count, 0) || 0;
    const filtered = Boolean(debouncedKeyword || system || category || angle);
    const libraryEmpty = Boolean(firstPage) && !query.isPlaceholderData && systemTotal === 0;

    useEffect(() => {
        bodyRef.current?.scrollTo({ top: 0 });
    }, [debouncedKeyword, system, category, angle]);

    useEffect(() => {
        const sentinel = sentinelRef.current;
        if (!sentinel || !query.hasNextPage) return;
        const observer = new IntersectionObserver(
            (entries) => {
                if (entries.some((entry) => entry.isIntersecting) && !query.isFetchingNextPage) void query.fetchNextPage();
            },
            { root: bodyRef.current, rootMargin: "480px" },
        );
        observer.observe(sentinel);
        return () => observer.disconnect();
    }, [query.hasNextPage, query.isFetchingNextPage, query.fetchNextPage, poses.length]);

    const resetFilters = () => {
        setKeyword("");
        setSystem(ALL);
        setCategory(ALL);
        setAngle(ALL);
    };

    const shownItem = (pose: PoseLibraryPose) => {
        const preferred = shownAngles[pose.key] || angle;
        return pose.items.find((item) => item.angle === preferred) || pose.items[0];
    };

    const showAngle = (pose: PoseLibraryPose, item: PoseLibraryItem) => setShownAngles((current) => ({ ...current, [pose.key]: item.angle }));

    const toggle = (pose: PoseLibraryPose, item: PoseLibraryItem) => {
        setPicked((current) => {
            const next = new Map(current);
            if (next.has(item.id)) next.delete(item.id);
            else if (next.size >= POSE_LIBRARY_MAX_USE) {
                message.warning(translateStudio("studioCopy.sb36606ddca2b", { p0: POSE_LIBRARY_MAX_USE }));
                return current;
            } else next.set(item.id, { item, pose });
            return next;
        });
    };

    const insert = async () => {
        const selection = Array.from(picked.values());
        if (!selection.length) return;
        setInserting(true);
        let payloads: InsertAssetPayload[];
        try {
            // 先由后端把原图复制成当前用户的资源，画布节点和生成任务只引用自己的资源。
            const copies = await copyPoseLibraryItems(selection.map(({ item }) => item.id));
            payloads = copies.map((copy) => ({
                kind: "image",
                dataUrl: resourceFileUrl(copy.resource.id),
                storageKey: resourceStorageKey(copy.resource.id),
                width: copy.resource.width,
                height: copy.resource.height,
                bytes: copy.resource.size,
                mimeType: copy.resource.mimeType,
                title: translateStudio("studioCopy.sae7354f1d351", { p0: copy.name, p1: copy.angle }),
            }));
        } catch (error) {
            message.error(error instanceof Error ? error.message : translateStudio("studioCopy.s0f84c230d023"));
            setInserting(false);
            return;
        }
        try {
            await onInsert(payloads);
            setPicked(new Map());
            onClose();
        } catch {
            // onInsert 已经提示了插入失败的原因，保留选择方便重试。
        } finally {
            setInserting(false);
        }
    };

    const angleOptions = [{ value: ALL, label: translateStudio("studioCopy.sfc11a814269f") }, ...(facets?.angles || []).map((item) => ({ value: item.name, label: item.name }))];
    const scopeLabel = [system || translateStudio("studioCopy.sb6ac96205003"), category].filter(Boolean).join(" · ");
    const selection = Array.from(picked.values());

    let content;
    if (query.isError && !poses.length) {
        content = <WorkspaceErrorState compact title={translateStudio("studioCopy.s61e355add0ff")} description={query.error instanceof Error ? query.error.message : undefined} onRetry={() => void query.refetch()} />;
    } else if (query.isPending) {
        content = (
            <div className="pose-grid" aria-busy="true" aria-label={translateStudio("studioCopy.s51fbcdd9447a")}>
                {Array.from({ length: SKELETON_CARDS }, (_, index) => (
                    <PoseCardSkeleton key={index} />
                ))}
            </div>
        );
    } else if (libraryEmpty) {
        content = (
            <WorkspaceState
                compact
                title={translateStudio("studioCopy.s650e43150c3b")}
                description={isAdmin ? translateStudio("studioCopy.s595531014ed9") : translateStudio("studioCopy.s9828aa34f1ad")}
                action={
                    isAdmin || onGallery ? (
                        <div className="flex flex-wrap justify-center gap-2">
                            {isAdmin && (
                                <Button type="primary" href="/admin/pose-library" target="_blank" rel="noopener">
                                    {translateStudio("studioCopy.sd49a6461d534")}
                                </Button>
                            )}
                            {onGallery && (
                                <Button disabled={inserting} onClick={onGallery}>
                                    {translateStudio("gallery.online")}
                                </Button>
                            )}
                        </div>
                    ) : undefined
                }
            />
        );
    } else if (!poses.length) {
        content = <WorkspaceNoResultsState compact query={debouncedKeyword} onClear={filtered ? resetFilters : undefined} />;
    } else {
        content = (
            <>
                <div className="pose-grid" data-refreshing={query.isPlaceholderData || undefined}>
                    {poses.map((pose) => {
                        const item = shownItem(pose);
                        return <PoseCard key={pose.key} pose={pose} item={item} picked={picked} onToggle={toggle} onShowAngle={showAngle} onPreview={(next) => setPreview({ pose, item: next })} />;
                    })}
                    {query.isFetchingNextPage ? Array.from({ length: 6 }, (_, index) => <PoseCardSkeleton key={`more-${index}`} />) : null}
                </div>
                <div ref={sentinelRef} className="pose-grid-end">
                    {!query.hasNextPage && poses.length > PAGE_SIZE ? translateStudio("studioCopy.sd511ef202d1c", { p0: firstPage?.total || 0 }) : null}
                </div>
            </>
        );
    }

    return (
        <>
            <AppModal open={open} title={null} footer={null} centered width="min(1240px, calc(100vw - 32px))" onCancel={() => (inserting ? undefined : onClose())} rootClassName="pose-library-modal" flush>
                <div className="pose-library" data-canvas-no-zoom>
                    <header className="pose-header">
                        <span className="pose-header-icon" aria-hidden>
                            <PersonStanding className="size-[18px]" />
                        </span>
                        <div className="min-w-0">
                            <h2 className="pose-header-title">{translateStudio("studioCopy.sa9626e9d58d8")}</h2>
                            <p className="pose-header-subtitle">{translateStudio("studioCopy.sfeaed1ca113d")}</p>
                        </div>
                        {libraryEmpty ? null : (
                            <Input
                                allowClear
                                className="pose-header-search"
                                prefix={<Search className="size-4 text-[var(--text-tertiary)]" />}
                                value={keyword}
                                placeholder={translateStudio("studioCopy.s32e86e8aa4f9")}
                                aria-label={translateStudio("studioCopy.scb9869ac9fe7")}
                                onChange={(event) => setKeyword(event.target.value)}
                            />
                        )}
                    </header>

                    <div className="pose-layout" data-empty={libraryEmpty || undefined}>
                        {libraryEmpty ? null : (
                            <nav className="pose-side" aria-label={translateStudio("studioCopy.sa0c48ee1e5ac")}>
                                <PoseSideGroup
                                    label={translateStudio("studioCopy.s53ff29bd1507")}
                                    allLabel={translateStudio("studioCopy.sb6ac96205003")}
                                    allCount={systemTotal}
                                    facets={facets?.systems}
                                    value={system}
                                    onGallery={onGallery && !inserting ? onGallery : undefined}
                                    onChange={(next) => {
                                        setSystem(next);
                                        setCategory(ALL);
                                    }}
                                />
                                <PoseSideGroup label={translateStudio("studioCopy.s515559957fd3")} allLabel={translateStudio("studioCopy.sa1054434857f")} facets={facets?.categories} value={category} onChange={setCategory} />
                            </nav>
                        )}

                        <section className="pose-main">
                            {libraryEmpty ? null : (
                                <div className="pose-toolbar">
                                    <div className="pose-toolbar-scope">
                                        <span className="truncate">{scopeLabel}</span>
                                        {firstPage ? (
                                            <span className="pose-toolbar-count">
                                                {firstPage.total}
                                                {translateStudio("studioCopy.sb344ae44965c")}
                                            </span>
                                        ) : null}
                                        {filtered ? (
                                            <button type="button" className="pose-toolbar-reset" onClick={resetFilters}>
                                                {translateStudio("studioCopy.s657d9cbf45ec")}
                                            </button>
                                        ) : null}
                                    </div>
                                    {facets?.angles.length ? <SegmentedControl size="sm" ariaLabel={translateStudio("studioCopy.s89c3e9d8bd81")} value={angle} options={angleOptions} onChange={setAngle} className="pose-toolbar-angles" /> : null}
                                </div>
                            )}
                            <div ref={bodyRef} className="pose-body" data-canvas-wheel-scroll>
                                {content}
                            </div>
                        </section>
                    </div>

                    <footer className="pose-dock">
                        <div className="pose-dock-tray" aria-label={translateStudio("studioCopy.s2a3d9e105f3b")}>
                            {selection.length ? (
                                selection.map(({ item, pose }) => (
                                    <button
                                        key={item.id}
                                        type="button"
                                        className="pose-dock-item"
                                        title={translateStudio("studioCopy.sb5539507ea30", { p0: pose.name, p1: item.angle })}
                                        aria-label={translateStudio("studioCopy.sd728e48ab12a", { p0: pose.name, p1: item.angle })}
                                        onClick={() => toggle(pose, item)}
                                    >
                                        <PoseImage src={poseLibraryFileUrl(item)} alt="" />
                                        <span className="pose-dock-remove">
                                            <X className="size-3" strokeWidth={2.5} />
                                        </span>
                                    </button>
                                ))
                            ) : (
                                <span className="pose-dock-hint">
                                    {translateStudio("studioCopy.s72c6fcd51315")}
                                    {POSE_LIBRARY_MAX_USE}
                                    {translateStudio("studioCopy.sf56a049fcc23")}
                                </span>
                            )}
                        </div>
                        <span className="pose-dock-count">
                            {translateStudio("studioCopy.s7ecf1cde6486")}
                            <strong>{selection.length}</strong> / {POSE_LIBRARY_MAX_USE}
                        </span>
                        {selection.length ? (
                            <Button type="text" disabled={inserting} onClick={() => setPicked(new Map())}>
                                {translateStudio("studioCopy.s1ef3de06b32e")}
                            </Button>
                        ) : null}
                        <Button type="primary" loading={inserting} disabled={!selection.length} onClick={() => void insert()}>
                            {translateStudio("studioCopy.s0048255c5fef")}
                        </Button>
                    </footer>
                </div>
            </AppModal>

            <AppModal open={Boolean(preview)} title={null} footer={null} centered width="min(960px, calc(100vw - 32px))" onCancel={() => setPreview(null)} rootClassName="pose-library-modal" flush>
                {preview ? (
                    <div className="pose-preview" data-canvas-no-zoom>
                        <div className="pose-preview-stage">
                            <PoseImage key={preview.item.id} src={poseLibraryFileUrl(preview.item, "image")} alt={`${preview.pose.name}（${preview.item.angle}）`} placeholder={poseLibraryFileUrl(preview.item)} />
                        </div>
                        <aside className="pose-preview-panel">
                            <div>
                                {preview.pose.code ? <span className="pose-preview-code">{preview.pose.code}</span> : null}
                                <h3 className="pose-preview-title">{preview.pose.name}</h3>
                                <p className="pose-preview-meta">
                                    {preview.pose.category} · {preview.pose.system}
                                </p>
                            </div>
                            {preview.pose.items.length > 1 ? (
                                <div>
                                    <div className="pose-preview-label">{translateStudio("studioCopy.s89c3e9d8bd81")}</div>
                                    <div className="pose-preview-angles">
                                        {preview.pose.items.map((option) => (
                                            <button
                                                key={option.id}
                                                type="button"
                                                className="pose-preview-angle"
                                                aria-pressed={option.id === preview.item.id}
                                                data-picked={picked.has(option.id) || undefined}
                                                onClick={() => setPreview({ pose: preview.pose, item: option })}
                                            >
                                                <PoseImage src={poseLibraryFileUrl(option)} alt="" />
                                                <span>{option.angle}</span>
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            ) : null}
                            <div className="pose-preview-actions">
                                <Button block type={picked.has(preview.item.id) ? "default" : "primary"} icon={picked.has(preview.item.id) ? undefined : <Check className="size-4" />} onClick={() => toggle(preview.pose, preview.item)}>
                                    {picked.has(preview.item.id) ? translateStudio("studioCopy.s74966e20df2e") : translateStudio("studioCopy.s0b3e336e9a45", { p0: preview.item.angle })}
                                </Button>
                                <Button block type="text" onClick={() => setPreview(null)}>
                                    {translateStudio("studioCopy.se9d5ca6c1406")}
                                </Button>
                            </div>
                        </aside>
                    </div>
                ) : null}
            </AppModal>
        </>
    );
}

function PoseSideGroup({ label, allLabel, allCount, facets, value, onChange, onGallery }: { label: string; allLabel: string; allCount?: number; facets?: PoseLibraryFacet[]; value: string; onChange: (value: string) => void; onGallery?: () => void }) {
    if (!facets?.length && !onGallery) return null;
    return (
        <div className="pose-side-group" role="group" aria-label={label}>
            <div className="pose-side-label">{label}</div>
            <button type="button" className="pose-side-item" aria-pressed={value === ALL} onClick={() => onChange(ALL)}>
                <span className="truncate">{allLabel}</span>
                {allCount !== undefined ? <span className="pose-side-count">{allCount}</span> : null}
            </button>
            {facets?.map((facet) => (
                <button key={facet.name} type="button" className="pose-side-item" aria-pressed={value === facet.name} title={facet.name} onClick={() => onChange(facet.name)}>
                    <span className="truncate">{facet.name}</span>
                    <span className="pose-side-count">{facet.count}</span>
                </button>
            ))}
            {onGallery && (
                <button type="button" className="pose-side-item" aria-haspopup="dialog" onClick={onGallery}>
                    {translateStudio("gallery.more")}
                </button>
            )}
        </div>
    );
}

function PoseCard({
    pose,
    item,
    picked,
    onToggle,
    onShowAngle,
    onPreview,
}: {
    pose: PoseLibraryPose;
    item: PoseLibraryItem;
    picked: Map<string, Picked>;
    onToggle: (pose: PoseLibraryPose, item: PoseLibraryItem) => void;
    onShowAngle: (pose: PoseLibraryPose, item: PoseLibraryItem) => void;
    onPreview: (item: PoseLibraryItem) => void;
}) {
    const selected = picked.has(item.id);
    const pickedAngles = pose.items.filter((option) => picked.has(option.id)).length;
    return (
        <article className="pose-card" data-selected={selected || undefined}>
            <div className="pose-card-media">
                <button
                    type="button"
                    className="pose-card-hit"
                    aria-pressed={selected}
                    aria-label={`${selected ? translateStudio("studioCopy.s74966e20df2e") : translateStudio("studioCopy.sc11330b85234")} ${pose.name} ${item.angle}`}
                    onClick={() => onToggle(pose, item)}
                >
                    <PoseImage src={poseLibraryFileUrl(item)} alt={`${pose.name}（${item.angle}）`} />
                </button>
                {pose.code ? <span className="pose-card-code">{pose.code}</span> : null}
                <span className="pose-card-check" aria-hidden>
                    <Check className="size-3.5" strokeWidth={3} />
                </span>
                <button type="button" className="pose-card-zoom" aria-label={translateStudio("studioCopy.s64d228094040", { p0: pose.name })} title={translateStudio("studioCopy.sa858e5aa221b")} onClick={() => onPreview(item)}>
                    <Maximize2 className="size-3.5" />
                </button>
            </div>
            <div className="pose-card-info">
                <div className="pose-card-name" title={pose.name}>
                    {pose.name}
                </div>
                <div className="pose-card-meta">
                    <span className="truncate">{pose.category}</span>
                    <span className="pose-card-angle">
                        {item.angle}
                        {pickedAngles > 1 ? translateStudio("studioCopy.s8a438a694e1b", { p0: pickedAngles }) : ""}
                    </span>
                </div>
            </div>
            {pose.items.length > 1 ? (
                <div className="pose-card-angles" role="group" aria-label={translateStudio("studioCopy.sb0a85417daa9", { p0: pose.name })}>
                    {pose.items.map((option) => (
                        <button
                            key={option.id}
                            type="button"
                            className="pose-card-angle-thumb"
                            aria-pressed={option.id === item.id}
                            aria-label={option.angle}
                            title={option.angle}
                            data-picked={picked.has(option.id) || undefined}
                            onClick={() => onShowAngle(pose, option)}
                        >
                            <PoseImage src={poseLibraryFileUrl(option)} alt="" />
                        </button>
                    ))}
                </div>
            ) : null}
        </article>
    );
}

function PoseCardSkeleton() {
    return (
        <div className="pose-card is-skeleton" aria-hidden>
            <div className="pose-card-media">
                <span className="pose-image" data-state="loading" />
            </div>
            <div className="pose-card-info">
                <span className="pose-skeleton-line" style={{ width: "72%" }} />
                <span className="pose-skeleton-line is-sm" style={{ width: "46%" }} />
            </div>
        </div>
    );
}

/**
 * 带加载态的姿势图：未加载时显示扫光骨架，加载完成后淡入；失败显示占位图标。
 * src 变化时整体重建，避免旧图的加载结果套到新图上。
 */
function PoseImage(props: { src: string; alt: string; placeholder?: string }) {
    return <PoseImageInner key={props.src} {...props} />;
}

function PoseImageInner({ src, alt, placeholder }: { src: string; alt: string; placeholder?: string }) {
    const [state, setState] = useState<"loading" | "loaded" | "error">("loading");
    // 浏览器缓存命中时 load 事件可能早于 React 绑定，挂载时直接检查 complete。
    const imageRef = useCallback((image: HTMLImageElement | null) => {
        if (image?.complete && image.naturalWidth > 0) setState("loaded");
    }, []);
    return (
        <span className="pose-image" data-state={state}>
            {/* 大图加载期间先铺一层已缓存的缩略图，原图加载完成后在其上淡入。 */}
            {placeholder ? <img className="pose-image-placeholder" src={placeholder} alt="" draggable={false} /> : null}
            {state === "error" ? (
                <span className="pose-image-fallback">
                    <ImageOff className="size-5" />
                </span>
            ) : (
                <img ref={imageRef} src={src} alt={alt} loading="lazy" decoding="async" draggable={false} onLoad={() => setState("loaded")} onError={() => setState("error")} />
            )}
        </span>
    );
}
