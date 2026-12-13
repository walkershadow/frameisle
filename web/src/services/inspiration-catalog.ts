/**
 * 灵感轻量索引与按需详情加载。
 *
 * 精选内容直接显示，静态卡片索引随后加载，完整提示词在打开详情时获取；
 * 浏览器 HTTP 缓存之外再做一层内存缓存，同一次会话只请求一遍。
 */
import { catalogIdOf, curatedInspirations, type CreationInspiration, type InspirationSourceId } from "@/lib/inspirations/catalog";
import { getPublicInspirationFeed, type InspirationFeed } from "@/services/api/inspiration-feed";
import { localizeInspiration } from "@/lib/inspirations/localize";
import { currentLocale } from "@/i18n";
import { canvasTemplateCards } from "@/lib/inspirations/canvas-templates";

/** manifest.json 里每个来源带的分类码译名表。 */
type SourceManifest = { revision?: string; count?: number; categories?: Record<string, string> };
type CatalogManifest = { generatedAt?: string; sources?: Record<string, SourceManifest> };

export type InspirationCategoryOption = {
    id: string;
    label: string;
    count: number;
};

export type InspirationCatalog = {
    /** 原创 + 全部外部来源，已按来源归并。 */
    entries: CreationInspiration[];
    /** 各来源的分类选项，只保留有条目的那些。 */
    categoriesBySource: Record<InspirationSourceId, InspirationCategoryOption[]>;
    /** 未知分类码的兜底译名表，页面直接用 code 显示。 */
    revisions: Record<string, string>;
    loadedAt: number;
};

const CATALOG_SOURCES: { key: InspirationSourceId; file: string }[] = [
    { key: "seedance", file: "/inspirations/seedance.json" },
    { key: "haohaoxue", file: "/inspirations/haohaoxue.json" },
    { key: "youmind", file: "/inspirations/youmind.json" },
];

let pending: Promise<InspirationCatalog> | null = null;

/** 首屏直接使用随应用发布的精选内容，不等待目录或上新接口。 */
export function initialInspirationCatalog(): InspirationCatalog {
    return {
        entries: [...canvasTemplateCards, ...curatedInspirations],
        categoriesBySource: { original: [], "chatgpt-prompts": [], seedance: [], haohaoxue: [], youmind: [] },
        revisions: {},
        loadedAt: 0,
    };
}

async function fetchJson<T>(url: string): Promise<T> {
    const response = await fetch(url, { headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error(`加载灵感目录失败：${url} 返回 HTTP ${response.status}`);
    return (await response.json()) as T;
}

/** 目录文件是构建期生成的，但仍然是外部数据：形状不对就抛错，不能当成空目录糊过去。 */
function readEntries(payload: unknown, file: string): CreationInspiration[] {
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error(`${file} 结构不是目录格式`);
    const entries = (payload as { entries?: unknown }).entries;
    if (!Array.isArray(entries)) throw new Error(`${file} 缺少 entries 列表`);
    return entries as CreationInspiration[];
}

/** 后端定时同步的上新条目只来自这两个来源；其他 sourceId 一律忽略。 */
const FEED_SOURCES = new Set<InspirationSourceId>(["seedance", "youmind"]);

/** 上新是静态目录之外的补充：拿不到就只展示静态目录，不影响灵感大厅本身。 */
function loadFeed(): Promise<InspirationFeed | null> {
    return getPublicInspirationFeed().catch((error) => {
        console.warn("灵感上新加载失败，只展示内置目录", error);
        return null;
    });
}

function isWebLink(value: string | undefined, httpsOnly = false) {
    if (!value) return false;
    try {
        const url = new URL(value);
        return url.protocol === "https:" || (!httpsOnly && url.protocol === "http:");
    } catch {
        return false;
    }
}

/** 静态目录已有的条目以静态目录为准（带人工译审和本地缩略图），上新只补目录里没有的。 */
function mergeFeed(entriesBySource: Map<InspirationSourceId, CreationInspiration[]>, feed: InspirationFeed | null, labelsOf: (sourceId: InspirationSourceId) => Record<string, string>) {
    if (!feed?.enabled) return;
    const known = new Set([...entriesBySource.values()].flat().map(catalogIdOf));
    for (const entry of feed.entries) {
        const sourceId = entry.sourceId as InspirationSourceId;
        if (!FEED_SOURCES.has(sourceId) || known.has(entry.id) || !entry.title || !entry.prompt || !isWebLink(entry.image, true)) continue;
        known.add(entry.id);
        entriesBySource.get(sourceId)?.push({
            id: entry.id,
            title: entry.title,
            // 与静态目录一致：没有中文摘要时用分类名做描述。
            description: entry.description || (entry.category ? (labelsOf(sourceId)[entry.category] ?? "") : ""),
            image: entry.image,
            mode: entry.mode,
            prompt: entry.prompt,
            originalPrompt: entry.originalPrompt,
            english: entry.english,
            sourceId,
            addedAt: entry.addedAt,
            ...(entry.category ? { category: entry.category } : {}),
            ...(entry.tags?.length ? { tags: entry.tags } : {}),
            ...(entry.credit ? { credit: entry.credit } : {}),
            ...(isWebLink(entry.sourceUrl) ? { sourceUrl: entry.sourceUrl } : {}),
            ...(entry.publishedAt ? { publishedAt: entry.publishedAt } : {}),
        });
    }
}

async function buildCatalog(): Promise<InspirationCatalog> {
    const [manifest, index] = await Promise.all([
        fetchJson<CatalogManifest>("/inspirations/manifest.json").catch(() => ({ sources: {} }) as CatalogManifest),
        fetchJson<unknown>("/inspirations/index.json").then((payload) => readEntries(payload, "index.json")),
    ]);

    const entriesBySource = new Map<InspirationSourceId, CreationInspiration[]>();
    CATALOG_SOURCES.forEach((source) =>
        entriesBySource.set(
            source.key,
            index.filter((entry) => entry.sourceId === source.key),
        ),
    );
    entriesBySource.set("original", [...canvasTemplateCards, ...curatedInspirations]);
    // 静态目录的分类名优先，上游新增的分类码再用上新接口带回的名称。
    const labelsOf = (sourceId: InspirationSourceId) => ({ ...(manifest.sources?.[sourceId]?.categories ?? {}) });

    const categoriesBySource = {} as Record<InspirationSourceId, InspirationCategoryOption[]>;
    const revisions: Record<string, string> = {};
    for (const [sourceId, sourceEntries] of entriesBySource) {
        if (manifest.sources?.[sourceId]?.revision) revisions[sourceId] = manifest.sources[sourceId]!.revision!;
        const labels = labelsOf(sourceId);
        const counts = new Map<string, number>();
        for (const entry of sourceEntries) {
            const category = entry.category?.trim();
            if (category) counts.set(category, (counts.get(category) ?? 0) + 1);
        }
        categoriesBySource[sourceId] = [...counts.entries()]
            .map(([id, count]) => ({ id, label: currentLocale() === "zh-CN" ? (labels[id] ?? id) : id.replace(/[-_]/g, " "), count }))
            .sort((left, right) => right.count - left.count || left.label.localeCompare(right.label, currentLocale()));
    }

    return {
        entries: [...entriesBySource.values()].flat(),
        categoriesBySource,
        revisions,
        loadedAt: Date.now(),
    };
}

/** Feed availability must never delay the static gallery. */
export async function appendInspirationFeed(catalog: InspirationCatalog): Promise<InspirationCatalog> {
    const feed = await loadFeed();
    if (!feed?.enabled) return catalog;
    const grouped = new Map<InspirationSourceId, CreationInspiration[]>();
    for (const entry of catalog.entries) {
        const source = entry.sourceId ?? "original";
        if (!grouped.has(source)) grouped.set(source, []);
        grouped.get(source)!.push(entry);
    }
    for (const source of FEED_SOURCES) if (!grouped.has(source)) grouped.set(source, []);
    mergeFeed(grouped, feed, (source) => feed.categories?.[source] ?? {});
    return { ...catalog, entries: [...grouped.values()].flat() };
}

const details = new Map<string, Promise<CreationInspiration>>();
export function loadInspirationDetail(item: CreationInspiration): Promise<CreationInspiration> {
    if (!item.detailPath) return Promise.resolve(item);
    const path = item.detailPath;
    if (!/^\/inspirations\/details\/[a-f0-9]{24}\.json$/.test(path)) return Promise.reject(new Error("无效的灵感详情地址"));
    let pendingDetail = details.get(path);
    if (!pendingDetail) {
        pendingDetail = fetchJson<CreationInspiration>(path)
            .then((loaded) => {
                if (catalogIdOf(loaded) !== catalogIdOf(item) || !loaded.prompt) throw new Error("灵感详情不匹配");
                return loaded;
            })
            .catch((error) => {
                details.delete(path);
                throw error;
            });
        details.set(path, pendingDetail);
    }
    return pendingDetail;
}

/** 管理员改了上新开关或刚同步完，下次进入灵感大厅重新拉取。 */
export function invalidateInspirationCatalog() {
    pending = null;
}

/** 同一次会话只拉一遍；失败后清空缓存，下次进入页面还能重试。 */
export function loadInspirationCatalog(): Promise<InspirationCatalog> {
    if (!pending) {
        pending = buildCatalog().catch((error) => {
            pending = null;
            throw error;
        });
    }
    return pending;
}

/** 首页画廊的池子：带本地缩略图的精选条目，正文一并带着，点卡片就能直接填词。 */
const GALLERY_POOL_FILE = "/inspirations/gallery-pool.json";

let galleryPool: Promise<CreationInspiration[]> | null = null;

/**
 * 池子有几百条、几百 KB，是全量目录之外的单独一份，只服务画廊一处。
 * 拿不到就退回打包的原创条目——画廊宁可少几张，也不该空着。
 */
export function loadGalleryPool(): Promise<CreationInspiration[]> {
    if (!galleryPool) {
        galleryPool = fetchJson<unknown>(GALLERY_POOL_FILE)
            .then((payload) => [...curatedInspirations, ...readEntries(payload, GALLERY_POOL_FILE)].map((entry) => localizeInspiration(entry)))
            .catch((error) => {
                console.warn("画廊池加载失败，退回打包的原创条目", error);
                galleryPool = null;
                return curatedInspirations;
            });
    }
    return galleryPool;
}
