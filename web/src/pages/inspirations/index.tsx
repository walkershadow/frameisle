import { translate as translateStudio } from "@/i18n";
import { hallPrompts, fetchHall, type HallCard } from "@/services/api/hall";
import { publishedCards } from "@/services/inspiration-hall";
import { currentLocale } from "@/i18n";
import { localizeInspiration } from "@/lib/inspirations/localize";
import { App, Button, Dropdown } from "antd";
import { ChevronDown, Download, Heart, Import, MoreHorizontal, Pencil, Plus, RotateCcw, SlidersHorizontal, Trash2 } from "lucide-react";
import { ListSearchInput } from "@/components/ui/base/list-search-input";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { PaginationBar } from "@/components/layout/workspace-page";
import { WorkspaceErrorState, WorkspaceLoadingState, WorkspaceState } from "@/components/layout/workspace-state";
import { SegmentedControl } from "@/components/ui/base/segmented-control";
import { Select } from "@/components/ui/base/select";
import { Tooltip } from "@/components/ui/base/tooltip";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { catalogIdOf, inspirationSourceOf, inspirationSources, type CreationInspiration, type InspirationSourceId } from "@/lib/inspirations/catalog";
import { isFreshInspiration, localDayKey, orderInspirationsByLatest, orderInspirationsForToday } from "@/lib/inspirations/daily-order";
import { isCustomInspiration, resolveInspirations } from "@/lib/inspirations/resolve";
import { initialInspirationCatalog, loadInspirationCatalog, loadInspirationDetail, appendInspirationFeed, type InspirationCatalog } from "@/services/inspiration-catalog";
import { inspirationKind } from "@/lib/inspirations/canvas-templates";
import { useNavigate } from "react-router";
import { workspacePath } from "@/lib/workspace-routes";
import { useInspirationStore } from "@/stores/use-inspiration-store";
import { useUserStore } from "@/stores/use-user-store";
import { InspirationCover, InspirationDetailModal } from "./inspiration-detail-modal";
import { InspirationEditorModal, type InspirationCategoryChoice } from "./inspiration-editor-modal";
import "./inspirations.css";
import { translate } from "@/i18n";

type SourceFilter = "all" | InspirationSourceId;
type ViewFilter = "all" | "favorites" | "hidden";
type ModeFilter = "all" | "canvas" | CreationInspiration["mode"];
type SortKey = "daily" | "latest" | "title";
/** 分类标签比编辑器里的选项多一个条目数，用于在标签上显示数量。 */
type CategoryChoice = InspirationCategoryChoice & { count: number };

/** 来源筛选的顺序。必须覆盖 inspirationSources 里全部有内容的来源，漏掉就会有条目筛不到。 */
const SOURCE_ORDER: InspirationSourceId[] = ["original", "chatgpt-prompts", "seedance", "haohaoxue", "youmind"];
const VIEW_OPTIONS: { label: string; value: ViewFilter }[] = [
    { label: translateStudio("studioCopy.s5c55a67935af"), value: "all" },
    { label: translateStudio("studioCopy.s60a53514eb92"), value: "favorites" },
    { label: translateStudio("studioCopy.s1f1bc0d5105c"), value: "hidden" },
];
const SORT_OPTIONS = [
    { label: translateStudio("studioCopy.sb8169ba39af1"), value: "daily" },
    { label: translateStudio("studioCopy.sb28dac403f8b"), value: "latest" },
    { label: translateStudio("studioCopy.s807d777eb3e6"), value: "title" },
];

/** 标签页隔夜后回到前台时换成新的一天，推荐顺序随之轮换，不必刷新页面。 */
function useLocalDayKey(): string {
    const [dayKey, setDayKey] = useState(() => localDayKey());
    useEffect(() => {
        const refresh = () => {
            if (document.visibilityState === "visible") setDayKey(localDayKey());
        };
        document.addEventListener("visibilitychange", refresh);
        return () => document.removeEventListener("visibilitychange", refresh);
    }, []);
    return dayKey;
}

/** 导出文件名带上日期，重复导出不会互相覆盖。 */
function exportFileName() {
    return `yingce-inspirations-${new Date().toISOString().slice(0, 10)}.json`;
}

function downloadText(text: string, fileName: string) {
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
    URL.revokeObjectURL(url);
}

export function InspirationHall({ onUse, onRequireLogin }: { onUse: (item: CreationInspiration) => void; onRequireLogin?: () => void }) {
    const { message, modal } = App.useApp();
    const navigate = useNavigate();
    const creatingTemplate = useRef(false);
    const detailRequest = useRef(0);
    const inspirationSourcesVisible = useUserStore((state) => state.features.inspirationSourcesVisible);

    const custom = useInspirationStore((state) => state.custom);
    const overrides = useInspirationStore((state) => state.overrides);
    const hidden = useInspirationStore((state) => state.hidden);
    const favorites = useInspirationStore((state) => state.favorites);
    const hydrated = useInspirationStore((state) => state.hydrated);
    const createEntry = useInspirationStore((state) => state.createEntry);
    const updateEntry = useInspirationStore((state) => state.updateEntry);
    const removeEntry = useInspirationStore((state) => state.removeEntry);
    const restoreEntry = useInspirationStore((state) => state.restoreEntry);
    const toggleFavorite = useInspirationStore((state) => state.toggleFavorite);
    const exportPayload = useInspirationStore((state) => state.exportPayload);
    const importPayload = useInspirationStore((state) => state.importPayload);

    const [shouldLoadCatalog, setShouldLoadCatalog] = useState(false);
    const [baseCatalog, setCatalog] = useState<InspirationCatalog | null>(initialInspirationCatalog);
    const [reloadKey, setReloadKey] = useState(0);
    const [hallError, setHallError] = useState(false);
    const [publications, setPublications] = useState<HallCard[]>([]);
    useEffect(() => {
        if (!shouldLoadCatalog) return;
        let controller: AbortController | undefined;
        function refresh() {
            controller?.abort();
            const request = new AbortController();
            controller = request;
            fetchHall(false, request.signal)
                .then((items) => {
                    if (!request.signal.aborted) {
                        setPublications(items);
                        setHallError(false);
                    }
                })
                .catch(() => {
                    if (!request.signal.aborted) {
                        setPublications([]);
                        setHallError(true);
                    }
                });
        }
        refresh();
        window.addEventListener("focus", refresh);
        window.addEventListener("hall-updated", refresh);
        return () => {
            controller?.abort();
            window.removeEventListener("focus", refresh);
            window.removeEventListener("hall-updated", refresh);
        };
    }, [shouldLoadCatalog, reloadKey]);
    const catalog = useMemo(() => baseCatalog && { ...baseCatalog, entries: [...publishedCards(publications), ...baseCatalog.entries.filter((item) => !item.canvasTemplateId)] }, [baseCatalog, publications]);
    const [loadError, setLoadError] = useState("");
    const [filtersOpen, setFiltersOpen] = useState(false);
    const sectionRef = useRef<HTMLElement>(null);

    const [source, setSource] = useState<SourceFilter>("all");
    const [modeFilter, setModeFilter] = useState<ModeFilter>(() => (new URLSearchParams(window.location.search).get("inspiration") === "canvas" ? "canvas" : "all"));
    const [category, setCategory] = useState("all");
    const [view, setView] = useState<ViewFilter>("all");
    const [sort, setSort] = useState<SortKey>("daily");
    const dayKey = useLocalDayKey();
    const [search, setSearch] = useState("");
    const debouncedSearch = useDebouncedValue(search, 250);
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(30);

    const [detail, setDetail] = useState<CreationInspiration | null>(null);
    const [editorOpen, setEditorOpen] = useState(false);
    const [editing, setEditing] = useState<CreationInspiration | null>(null);
    const importRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        const section = sectionRef.current;
        if (!section) return;
        if (typeof IntersectionObserver === "undefined") {
            setShouldLoadCatalog(true);
            return;
        }
        const observer = new IntersectionObserver(
            ([entry]) => {
                if (!entry?.isIntersecting) return;
                setShouldLoadCatalog(true);
                observer.disconnect();
            },
            { rootMargin: "240px" },
        );
        observer.observe(section);
        return () => observer.disconnect();
    }, []);

    useEffect(() => {
        if (!shouldLoadCatalog) return;
        let cancelled = false;
        setLoadError("");
        loadInspirationCatalog()
            .then((loaded) => {
                if (!cancelled) setCatalog(loaded);
                return appendInspirationFeed(loaded).then((updated) => {
                    if (!cancelled) setCatalog(updated);
                });
            })
            .catch((error) => {
                if (!cancelled) setLoadError(error instanceof Error ? error.message : translateStudio("studioCopy.s80b1cbee27e8"));
            });
        return () => {
            cancelled = true;
        };
    }, [shouldLoadCatalog, reloadKey]);

    useEffect(() => {
        if (!inspirationSourcesVisible) setSource("all");
    }, [inspirationSourcesVisible]);

    // 筛选条件或推荐日期一变就回第一页，否则会停在一个已经不存在的位置上。
    useEffect(() => {
        setPage(1);
    }, [source, modeFilter, category, view, sort, debouncedSearch, pageSize, dayKey]);

    const overlay = useMemo(() => ({ custom, overrides, hidden }), [custom, hidden, overrides]);
    const resolved = useMemo(() => (catalog ? resolveInspirations(catalog.entries, overlay) : []), [catalog, overlay]);

    /** 隐藏态在合成结果里已经滤掉了，单独还原一份给「已隐藏」视图。 */
    const hiddenItems = useMemo(() => {
        if (!catalog) return [];
        const hiddenSet = new Set(hidden);
        return catalog.entries.filter((item) => hiddenSet.has(catalogIdOf(item))).map((item) => localizeInspiration(item));
    }, [catalog, hidden]);

    const categoryLabels = useMemo(() => {
        const map = new Map<string, Map<string, string>>();
        for (const [sourceId, options] of Object.entries(catalog?.categoriesBySource ?? {})) {
            map.set(sourceId, new Map(options.map((option) => [option.id, option.label])));
        }
        return map;
    }, [catalog]);

    const categoryLabel = useCallback(
        (item: CreationInspiration) => {
            const code = item.category?.trim();
            if (!code) return translateStudio("studioCopy.s54b89f901274");
            return categoryLabels.get(item.sourceId ?? "original")?.get(code) ?? code;
        },
        [categoryLabels],
    );

    /** 分类跟随当前来源，并纳入自建和改写后的条目。 */
    const categoryChoices = useMemo<CategoryChoice[]>(() => {
        const merged = new Map<string, { label: string; count: number }>();
        for (const item of [...resolved, ...hiddenItems]) {
            if (source !== "all" && (item.sourceId ?? "original") !== source) continue;
            const value = item.category?.trim();
            if (!value) continue;
            const current = merged.get(value);
            merged.set(value, { label: current?.label ?? categoryLabel(item), count: (current?.count ?? 0) + 1 });
        }
        return [...merged.entries()].sort((left, right) => right[1].count - left[1].count || left[1].label.localeCompare(right[1].label, "zh-Hans-CN")).map(([value, { label, count }]) => ({ value, label, count }));
    }, [categoryLabel, hiddenItems, resolved, source]);

    const sourceCounts = useMemo(() => {
        const counts = new Map<SourceFilter, number>();
        counts.set("all", resolved.length + hiddenItems.length);
        for (const item of [...resolved, ...hiddenItems]) {
            const key = item.sourceId ?? "original";
            counts.set(key, (counts.get(key) ?? 0) + 1);
        }
        return counts;
    }, [resolved, hiddenItems]);

    /** 图片 / 视频 / 文本是库里的两大主类（文本较少），按当前视图与来源统计数量。 */
    const modeCounts = useMemo(() => {
        const counts: Record<ModeFilter, number> = { all: 0, image: 0, video: 0, text: 0, canvas: 0 };
        const pool = view === "hidden" ? hiddenItems : resolved;
        const favoriteSet = new Set(favorites);
        for (const item of pool) {
            if (view === "favorites" && !favoriteSet.has(catalogIdOf(item))) continue;
            if (source !== "all" && (item.sourceId ?? "original") !== source) continue;
            counts.all += 1;
            counts[inspirationKind(item)] += 1;
        }
        return counts;
    }, [view, resolved, hiddenItems, favorites, source]);

    const modeOptions = useMemo(
        () =>
            (
                [
                    { label: translateStudio("studioCopy.s5c55a67935af"), value: "all" },
                    { label: translateStudio("studioCopy.sd24c10d37db0"), value: "image" },
                    { label: translateStudio("studioCopy.sc20f7618d330"), value: "video" },
                    { label: translateStudio("studioCopy.sdd81861811e5"), value: "text" },
                    { label: currentLocale() === "zh-CN" ? "画布" : "Canvas", value: "canvas" },
                ] as const
            ).map((option) => ({
                value: option.value,
                label: (
                    <>
                        <span>{option.label}</span>
                        {catalog ? <span className="inspiration-mode-count app-segmented-count">{modeCounts[option.value].toLocaleString("zh-CN")}</span> : null}
                    </>
                ),
                title: catalog ? translateStudio("studioCopy.s56f94c3eda0a", { p0: option.label, p1: modeCounts[option.value] }) : option.label,
            })),
        [catalog, modeCounts],
    );

    const visible = useMemo(() => {
        const pool = view === "hidden" ? hiddenItems : resolved;
        const keyword = debouncedSearch.trim().toLowerCase();
        const favoriteSet = new Set(favorites);
        const filtered = pool.filter((item) => {
            if (view === "favorites" && !favoriteSet.has(catalogIdOf(item))) return false;
            if (source !== "all" && (item.sourceId ?? "original") !== source) return false;
            if (modeFilter !== "all" && inspirationKind(item) !== modeFilter) return false;
            if (category !== "all" && (item.category?.trim() ?? "") !== category) return false;
            if (!keyword) return true;
            const haystack = [item.title, item.description, item.category, categoryLabel(item), ...(item.tags ?? [])].join(" ").toLowerCase();
            return haystack.includes(keyword);
        });
        if (sort === "title") return [...filtered].sort((left, right) => left.title.localeCompare(right.title, currentLocale()));
        // 自建条目固定在最前，刚建好的条目不会被打散到后面几页；内置条目按当天顺序轮换，上新排在前面。
        const own = filtered.filter((item) => isCustomInspiration(catalogIdOf(item)));
        const builtIn = filtered.filter((item) => !isCustomInspiration(catalogIdOf(item)));
        return [...own, ...(sort === "latest" ? orderInspirationsByLatest(builtIn, dayKey) : orderInspirationsForToday(builtIn, dayKey, Date.now())).sort((a, b) => (b.hallRank || 0) - (a.hallRank || 0))];
    }, [view, resolved, hiddenItems, debouncedSearch, favorites, source, modeFilter, category, sort, categoryLabel, dayKey]);
    const freshCount = useMemo(() => {
        const now = Date.now();
        return visible.filter((item) => isFreshInspiration(item, now)).length;
    }, [visible]);

    const lastPage = Math.max(1, Math.ceil(visible.length / pageSize));
    const currentPage = Math.min(page, lastPage);
    const paged = useMemo(() => visible.slice((currentPage - 1) * pageSize, currentPage * pageSize), [visible, currentPage, pageSize]);
    useEffect(() => {
        setPage((current) => Math.min(current, lastPage));
    }, [lastPage]);

    const handlePageChange = (next: number, size: number) => {
        setPage(next);
        setPageSize(size);
        window.requestAnimationFrame(() => {
            sectionRef.current?.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
        });
    };

    const handleUse = useCallback(
        async (item: CreationInspiration) => {
            if (!item.canvasTemplateId) {
                setDetail(null);
                onUse(item);
                return;
            }
            if (creatingTemplate.current) return;
            if (!useUserStore.getState().user?.id) {
                onRequireLogin?.();
                return;
            }
            creatingTemplate.current = true;
            const hide = message.loading({ content: currentLocale() === "zh-CN" ? "正在创建画布…" : "Creating canvas…", duration: 0 });
            try {
                const { createInspirationCanvas } = await import("@/services/inspiration-canvas");
                const result = await createInspirationCanvas(item.canvasTemplateId, item.hallEdition);
                if (result.notices.length) message.warning(result.notices.join(" · "), 8);
                if (result.syncError) message.warning("画布已保存到本地，服务端同步失败，请在画布内重试同步");
                setDetail(null);
                navigate(workspacePath(`/canvas/${result.id}`));
            } catch (error) {
                message.error(error instanceof Error ? error.message : "创建画布失败");
            } finally {
                hide();
                creatingTemplate.current = false;
            }
        },
        [onUse, onRequireLogin, message, navigate],
    );

    const openEntry = async (item: CreationInspiration, edit = false) => {
        const request = ++detailRequest.current;
        const hide = message.loading({ content: currentLocale() === "zh-CN" ? "正在打开灵感…" : "Loading inspiration…", duration: 0 });
        try {
            const loaded = item.canvasTemplateId && item.hallEdition ? { ...item, ...(await hallPrompts(item.canvasTemplateId, item.hallEdition)) } : await loadInspirationDetail(item);
            if (request !== detailRequest.current) return;
            const resolved = resolveInspirations([loaded], { ...overlay, custom: [], hidden: [] })[0];
            const complete = isCustomInspiration(catalogIdOf(item)) ? item : resolved;
            if (!complete) return;
            if (edit) {
                setEditing(complete);
                setEditorOpen(true);
            } else setDetail(complete);
        } catch (error) {
            message.error(error instanceof Error ? error.message : "加载灵感失败");
        } finally {
            hide();
        }
    };

    const handleCopy = useCallback(
        (text: string, label: string) => {
            void navigator.clipboard.writeText(text).then(
                () => message.success(translateStudio("studioCopy.s1acc516d06d3", { p0: label })),
                () => message.error(translateStudio("studioCopy.s75ec1b3caa0a")),
            );
        },
        [message],
    );

    const handleDelete = useCallback(
        (item: CreationInspiration) => {
            const id = catalogIdOf(item);
            const isCustom = isCustomInspiration(id);
            modal.confirm({
                className: "workspace-modal workspace-modal-compact",
                title: isCustom ? translateStudio("studioCopy.s3374c5ac5366") : translateStudio("studioCopy.s95b3b75d3ad1"),
                content: isCustom ? translateStudio("studioCopy.sc7250b61d696", { p0: item.title }) : translateStudio("studioCopy.s082a6d6c4fdd", { p0: item.title }),
                okText: isCustom ? translateStudio("studioCopy.s2f9daa828907") : translateStudio("studioCopy.s145219e726b8"),
                okButtonProps: { danger: true },
                cancelText: translateStudio("studioCopy.s670ec25af841"),
                onOk: () => {
                    removeEntry(id);
                    if (detail && catalogIdOf(detail) === id) setDetail(null);
                    message.success(isCustom ? translateStudio("studioCopy.s077a6d37719a") : translateStudio("studioCopy.s1f1bc0d5105c"));
                },
            });
        },
        [detail, message, modal, removeEntry],
    );

    const handleSubmit = useCallback(
        (draft: Parameters<typeof createEntry>[0]) => {
            if (editing) {
                updateEntry(catalogIdOf(editing), draft);
                message.success(translateStudio("studioCopy.s1045a8e6978f"));
                setDetail((current) => (current && catalogIdOf(current) === catalogIdOf(editing) ? { ...current, ...draft } : current));
                setEditing(null);
                return;
            }
            createEntry(draft);
            // 新建后把筛选整体清掉：自建条目的来源固定是「原创」、分类也常和当前筛选不符，
            // 不清的话用户刚点完"创建"却看不到自己建的东西。
            setSource("all");
            setModeFilter("all");
            setCategory("all");
            setView("all");
            setSort("daily");
            setSearch("");
            setPage(1);
            message.success(translateStudio("studioCopy.sf7659d2ea264"));
        },
        [createEntry, editing, message, updateEntry],
    );

    const handleExport = useCallback(() => {
        downloadText(exportPayload(), exportFileName());
        message.success(translateStudio("studioCopy.sbd059688b71b"));
    }, [exportPayload, message]);

    const handleImportFile = useCallback(
        async (file: File) => {
            try {
                const result = importPayload(await file.text());
                message.success(translateStudio("studioCopy.s9be2d32f0635", { p0: result.created, p1: result.updated, p2: result.skipped ? translateStudio("studioCopy.sa9fadf3d9e8a", { p0: result.skipped }) : "" }));
            } catch (error) {
                message.error(error instanceof Error ? error.message : translateStudio("studioCopy.s01aaebc96af1"));
            }
        },
        [importPayload, message],
    );

    const advancedFilterCount = Number(source !== "all") + Number(category !== "all") + Number(view !== "all") + Number(sort !== "daily");
    const hasFilters = Boolean(advancedFilterCount || modeFilter !== "all" || search.trim());
    const resetFilters = () => {
        setSource("all");
        setModeFilter("all");
        setCategory("all");
        setView("all");
        setSort("daily");
        setSearch("");
    };

    return (
        <section ref={sectionRef} id="creation-inspirations" className="inspiration-hall" aria-labelledby="inspiration-hall-title">
            <header className="inspiration-hall-header">
                <div>
                    <h2 id="inspiration-hall-title">{translate("studio.hall")}</h2>
                    <p>{translate("studio.hallDescription")}</p>
                </div>
                <div className="inspiration-hall-actions">
                    <Button
                        disabled={!hydrated}
                        icon={<Plus className="size-4" />}
                        onClick={() => {
                            setEditing(null);
                            setEditorOpen(true);
                        }}
                    >
                        {translateStudio("studioCopy.se2acafcfee74")}
                    </Button>
                    <Dropdown
                        trigger={["click"]}
                        placement="bottomRight"
                        menu={{
                            items: [
                                { key: "import", label: translateStudio("studioCopy.scb6808d485ff"), icon: <Import className="size-4" />, disabled: !hydrated },
                                { key: "export", label: translateStudio("studioCopy.sc0001c71c7ed"), icon: <Download className="size-4" />, disabled: !hydrated },
                            ],
                            onClick: ({ key }) => {
                                if (key === "import") importRef.current?.click();
                                if (key === "export") handleExport();
                            },
                        }}
                    >
                        <Button type="text" icon={<MoreHorizontal className="size-4" />} aria-label={translateStudio("studioCopy.sea226068619b")} title={translateStudio("studioCopy.s9f07d2ce4115")} />
                    </Dropdown>
                </div>
            </header>

            <div className="inspiration-hall-toolbar">
                <SegmentedControl options={modeOptions} value={modeFilter} onChange={(value) => setModeFilter(value as ModeFilter)} ariaLabel={translateStudio("studioCopy.s809eac71ed15")} className="inspiration-hall-modes" />
                <ListSearchInput placeholder={translateStudio("studioCopy.sb98a75877b42")} aria-label={translateStudio("studioCopy.s4e9d3ece163e")} value={search} onValueChange={setSearch} className="inspiration-hall-search" />
                <Button type="text" icon={<SlidersHorizontal className="size-4" />} aria-expanded={filtersOpen} aria-controls="inspiration-hall-filters" onClick={() => setFiltersOpen((open) => !open)} className="inspiration-hall-filter-toggle">
                    {translateStudio("studioCopy.sdbdccc3594d6")}
                    {advancedFilterCount ? ` · ${advancedFilterCount}` : ""}
                    <ChevronDown className={filtersOpen ? "is-open" : undefined} aria-hidden="true" />
                </Button>
                <span className="inspiration-hall-count" role="status">
                    {catalog && hydrated ? translateStudio("studioCopy.sede2c86a33b1", { p0: visible.length.toLocaleString("zh-CN"), p1: freshCount ? translateStudio("studioCopy.se0946c1e6f33", { p0: freshCount.toLocaleString("zh-CN") }) : "" }) : ""}
                </span>
            </div>

            {filtersOpen ? (
                <div id="inspiration-hall-filters" className="inspiration-hall-filters" role="group" aria-label={translateStudio("studioCopy.s8de848ed3315")}>
                    <div className="inspiration-hall-field">
                        <span>{translateStudio("studioCopy.s80226b7aa57e")}</span>
                        <Select options={VIEW_OPTIONS} value={view} onChange={(value) => setView(value as ViewFilter)} ariaLabel={translateStudio("studioCopy.s260a03d1a654")} />
                    </div>
                    {inspirationSourcesVisible ? (
                        <div className="inspiration-hall-field">
                            <span>{translateStudio("studioCopy.sa488e93d69cc")}</span>
                            <Select
                                options={[
                                    { label: translateStudio("studioCopy.s9f357adb6100"), value: "all" },
                                    ...SOURCE_ORDER.filter((key) => (sourceCounts.get(key) ?? 0) > 0).map((key) => ({
                                        label: `${inspirationSourceOf({ sourceId: key } as CreationInspiration).name ?? inspirationSourceOf({ sourceId: key } as CreationInspiration).label} (${sourceCounts.get(key) ?? 0})`,
                                        value: key,
                                    })),
                                ]}
                                value={source}
                                onChange={(value) => {
                                    setSource(value as SourceFilter);
                                    setCategory("all");
                                }}
                                ariaLabel={translateStudio("studioCopy.s0a29f3a991d9")}
                            />
                        </div>
                    ) : null}
                    <div className="inspiration-hall-field">
                        <span>{translateStudio("studioCopy.s515559957fd3")}</span>
                        <Select
                            showSearch
                            optionFilterProp="label"
                            options={[{ label: translateStudio("studioCopy.sa1054434857f"), value: "all" }, ...categoryChoices.map((choice) => ({ value: choice.value, label: `${choice.label} (${choice.count})` }))]}
                            value={category}
                            onChange={setCategory}
                            ariaLabel={translateStudio("studioCopy.sd4619f98eef2")}
                        />
                    </div>
                    <div className="inspiration-hall-field">
                        <span>{translateStudio("studioCopy.sa96c9a854190")}</span>
                        <Select options={SORT_OPTIONS} value={sort} onChange={(value) => setSort(value as SortKey)} ariaLabel={translateStudio("studioCopy.s20a785f2842b")} />
                    </div>
                    {hasFilters ? (
                        <Button type="text" icon={<RotateCcw className="size-4" />} onClick={resetFilters} className="inspiration-hall-reset">
                            {translateStudio("studioCopy.s13a431e59b65")}
                        </Button>
                    ) : null}
                </div>
            ) : null}

            <div className="inspiration-hall-results">
                {hallError && <WorkspaceErrorState compact title={currentLocale() === "zh-CN" ? "公开灵感暂时无法加载" : "Published inspirations are temporarily unavailable"} onRetry={() => setReloadKey((key) => key + 1)} />}
                {loadError ? <WorkspaceErrorState title={translateStudio("studioCopy.s80b1cbee27e8")} description={loadError} onRetry={() => setReloadKey((key) => key + 1)} /> : null}
                {!shouldLoadCatalog ? (
                    <div className="inspiration-hall-deferred" aria-hidden="true" />
                ) : !catalog || !hydrated ? (
                    <WorkspaceLoadingState label={translateStudio("studioCopy.sa9f29e5358cb")} rows={3} />
                ) : paged.length ? (
                    <>
                        <div className="inspiration-gallery">
                            {paged.map((item) => {
                                const id = catalogIdOf(item);
                                return (
                                    <InspirationCard
                                        key={id}
                                        item={item}
                                        favorite={favorites.includes(id)}
                                        hidden={view === "hidden"}
                                        showSources={inspirationSourcesVisible}
                                        categoryLabel={categoryLabel(item)}
                                        onOpen={() => void openEntry(item)}
                                        onToggleFavorite={() => toggleFavorite(id)}
                                        onRestore={() => {
                                            restoreEntry(id);
                                            message.success(translateStudio("studioCopy.s9f005232e9d9"));
                                        }}
                                        onEdit={() => {
                                            void openEntry(item, true);
                                        }}
                                        onDelete={() => handleDelete(item)}
                                    />
                                );
                            })}
                        </div>
                        <PaginationBar current={currentPage} pageSize={pageSize} total={visible.length} pageSizeOptions={[30, 60, 90]} alwaysShow onChange={handlePageChange} />
                    </>
                ) : (
                    <WorkspaceState
                        icon="empty"
                        kind={hasFilters ? "no-results" : "first-use"}
                        title={
                            hasFilters && search.trim()
                                ? translateStudio("studioCopy.s9654243b4d23", { p0: search.trim() })
                                : view === "favorites"
                                  ? translateStudio("studioCopy.s45bd81dd675c")
                                  : view === "hidden"
                                    ? translateStudio("studioCopy.sbae5a4444e41")
                                    : translateStudio("studioCopy.s6502cf1a3596")
                        }
                        description={view === "favorites" ? translateStudio("studioCopy.s65f84947fbd1") : translateStudio("studioCopy.s87b875a39205")}
                        action={hasFilters ? <Button onClick={resetFilters}>{translateStudio("studioCopy.s657d9cbf45ec")}</Button> : undefined}
                    />
                )}
            </div>

            <input
                ref={importRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) void handleImportFile(file);
                }}
            />
            <InspirationDetailModal
                item={detail}
                favorite={detail ? favorites.includes(catalogIdOf(detail)) : false}
                categoryLabel={categoryLabel}
                onClose={() => setDetail(null)}
                onUse={handleUse}
                onCopy={handleCopy}
                onToggleFavorite={(item) => toggleFavorite(catalogIdOf(item))}
                onEdit={(item) => {
                    setDetail(null);
                    setEditing(item);
                    setEditorOpen(true);
                }}
                onDelete={handleDelete}
            />
            <InspirationEditorModal
                open={editorOpen}
                item={editing}
                categoryOptions={categoryChoices}
                onClose={() => {
                    setEditorOpen(false);
                    setEditing(null);
                }}
                onSubmit={handleSubmit}
            />
        </section>
    );
}

function InspirationCard({
    item,
    favorite,
    hidden,
    showSources,
    categoryLabel,
    onOpen,
    onToggleFavorite,
    onRestore,
    onEdit,
    onDelete,
}: {
    item: CreationInspiration;
    favorite: boolean;
    hidden: boolean;
    showSources: boolean;
    categoryLabel: string;
    onOpen: () => void;
    onToggleFavorite: () => void;
    onRestore: () => void;
    onEdit: () => void;
    onDelete: () => void;
}) {
    const [menuOpen, setMenuOpen] = useState(false);
    const favoriteLabel = favorite ? translateStudio("studioCopy.sdca60869e7d2") : translateStudio("studioCopy.s60a53514eb92");
    return (
        <article className="inspiration-card">
            <button type="button" className="inspiration-card-open" aria-label={translateStudio("studioCopy.s99719cbeba72", { p0: item.title })} aria-haspopup="dialog" onClick={onOpen}>
                <span className="inspiration-card-cover">
                    {item.image ? (
                        <InspirationCover key={item.image} image={item.image} />
                    ) : item.previewVideo ? (
                        <video muted playsInline preload="metadata" className="h-full w-full object-cover" src={item.previewVideo} />
                    ) : (
                        <div className="flex h-full items-center overflow-hidden bg-muted p-4 text-left text-sm">
                            <p className="line-clamp-5">{item.prompt || item.title}</p>
                        </div>
                    )}
                    {isFreshInspiration(item, Date.now()) ? <span className="inspiration-card-new">{translateStudio("studioCopy.s3cc493bc5b3b")}</span> : null}
                    {showSources ? <span className="inspiration-card-source">{inspirationSourceOf(item)?.label ?? translateStudio("studioCopy.s44f150c6bfef")}</span> : null}
                </span>
                <span className="inspiration-card-body">
                    <strong className="inspiration-card-title">{item.title}</strong>
                    <span className="inspiration-card-desc">{item.description}</span>
                    <span className="inspiration-card-tags">
                        <span className="inspiration-chip">{categoryLabel}</span>
                        {item.ratio ? <span className="inspiration-chip">{item.ratio}</span> : null}
                        {showSources && item.credit ? <span className="inspiration-chip">{item.credit}</span> : null}
                    </span>
                </span>
            </button>
            <div className={`inspiration-card-actions${favorite || menuOpen ? " is-visible" : ""}`}>
                <Tooltip title={favoriteLabel}>
                    <button type="button" data-icon-only className="inspiration-card-action" aria-label={`${favoriteLabel}：${item.title}`} aria-pressed={favorite} onClick={onToggleFavorite}>
                        <span aria-hidden="true">
                            <Heart className="size-3.5" fill={favorite ? "currentColor" : "none"} />
                        </span>
                    </button>
                </Tooltip>
                {hidden ? (
                    <Tooltip title={translateStudio("studioCopy.s38f0f1404f1a")}>
                        <button type="button" data-icon-only className="inspiration-card-action" aria-label={translateStudio("studioCopy.s875abe521b05", { p0: item.title })} onClick={onRestore}>
                            <span aria-hidden="true">
                                <RotateCcw className="size-3.5" />
                            </span>
                        </button>
                    </Tooltip>
                ) : (
                    <Dropdown
                        trigger={["click"]}
                        placement="bottomRight"
                        open={menuOpen}
                        onOpenChange={setMenuOpen}
                        menu={{
                            items: [
                                { key: "edit", icon: <Pencil className="size-3.5" />, label: translateStudio("studioCopy.s051836569928"), onClick: onEdit },
                                {
                                    key: "delete",
                                    icon: <Trash2 className="size-3.5" />,
                                    label: isCustomInspiration(catalogIdOf(item)) ? translateStudio("studioCopy.s2f9daa828907") : translateStudio("studioCopy.s145219e726b8"),
                                    danger: true,
                                    onClick: onDelete,
                                },
                            ],
                        }}
                    >
                        <button type="button" data-icon-only className="inspiration-card-action" aria-label={translateStudio("studioCopy.s086a8f637ee5", { p0: item.title })} aria-haspopup="menu" aria-expanded={menuOpen}>
                            <span aria-hidden="true">
                                <MoreHorizontal className="size-3.5" />
                            </span>
                        </button>
                    </Dropdown>
                )}
            </div>
        </article>
    );
}

export default InspirationHall;
