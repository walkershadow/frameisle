export const galleryBase = (import.meta.env.DEV && import.meta.env.VITE_REFERENCE_GALLERY_URL) || "https://walkershadow.github.io/ai-girls-gallery/";
export const galleryOrigin = new URL(galleryBase).origin;

const remote = {
    portrait: ["人物", "https://ai-portrait-gallery.pages.dev/img/full/"],
    costume: ["服装", "https://ai-costume-gallery.pages.dev/png/"],
    pose: ["姿势", "https://ai-pose-gallery.pages.dev/img/"],
    depth: ["深度", "https://ai-pose-depth-gallery.pages.dev/img/"],
} as const;
export const collections = {
    scene: { label: "场景", items: { "rural-life": "乡村生活", "urban-live-action": "都市街景", "space-opera": "太空世界", "palace-hanfu": "宫廷" } },
    composition: { label: "摄影构图", items: { "real-life": "写实人物", "period-live-action": "古装人物", "sweet-romance": "双人关系", "nature-healing": "自然景致" } },
    lighting: { label: "光影", items: { "film-noir": "黑色电影", "cyberpunk-neon": "霓虹", "retro-hong-kong": "复古港风", "suspense-noir": "悬疑" } },
    style: { label: "风格", items: { watercolor: "水彩", "clay-stop-motion": "黏土", "ink-narrative": "水墨", "chinese-2d": "国风动画", "woodcut-print": "木刻", "ukiyo-e": "浮世绘" } },
} as const;
export type Collection = keyof typeof collections;
export type Reference = { site: keyof typeof remote | Collection; id: string };
export type Recipe = { references: Reference[]; prompt: string; aspect?: string; mode: "board" | "multi"; language?: string; framing?: string; angle?: string };
export function referenceInfo({ site, id }: Reference) {
    if (typeof site !== "string" || typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(id)) throw Error("无效的参考图编号");
    if (Object.hasOwn(remote, site)) {
        const [name, path] = remote[site as keyof typeof remote];
        const thumb = site === "portrait" ? "img/thumb/" : "thumbs/";
        return { title: name + " " + id, url: path + id + ".png", preview: galleryBase + site + "/" + thumb + id + (site === "pose" || site === "depth" ? ".jpg" : ".webp") };
    }
    if (Object.hasOwn(collections, site)) {
        const items: Record<string, string> = collections[site as Collection].items;
        if (Object.hasOwn(items, id)) {
            const url = "/short-drama-styles/" + id + ".jpg";
            return { title: items[id], url, preview: url };
        }
    }
    throw Error("未知图库或参考图");
}
export function parseRecipe(value: unknown): Recipe {
    const data = value as Recipe;
    if (!Array.isArray(data?.references) || !data.references.length || data.references.length > 8 || typeof data.prompt !== "string" || data.prompt.length > 16000 || !["multi", "board"].includes(data.mode))
        throw Error("搭配数据无效，请选择 1–8 张图并将提示词限制在 16000 字符内");
    if (data.aspect !== undefined && (typeof data.aspect !== "string" || !["3:4", "2:3", "4:5", "9:16", "1:1"].includes(data.aspect))) throw Error("图片比例无效");
    const references = data.references.map((entry) => {
        if (!entry || typeof entry !== "object") throw Error("参考图数据无效");
        const { site, id } = entry;
        referenceInfo({ site, id });
        return { site, id };
    });
    if (new Set(references.map((r) => r.site + "/" + r.id)).size !== references.length) throw Error("不能重复添加同一参考图");
    const label = (s: unknown) => (typeof s === "string" ? s.slice(0, 32) : undefined);
    return { references, prompt: data.prompt, aspect: data.aspect, mode: data.mode, language: label(data.language), angle: label(data.angle), framing: label(data.framing) };
}
export function receiveRecipe(event: MessageEvent, source: Window | null) {
    if (!source || event.source !== source || event.origin !== galleryOrigin || event.data?.type !== "frameisle.gallery" || event.data.version !== 1) return;
    return parseRecipe(event.data.recipe);
}

// A tab-local, short-lived ticket survives authentication without putting prompts in URLs.
export function stageRecipe(recipe: Recipe, scope: string) {
    const key = crypto.randomUUID();
    sessionStorage.setItem("gallery:" + key, JSON.stringify({ scope, expires: Date.now() + 900000, recipe: parseRecipe(recipe) }));
    return key;
}
export function takeRecipe(key: string, scope: string) {
    const name = "gallery:" + key;
    const data = JSON.parse(sessionStorage.getItem(name) || "null");
    if (data && data.expires <= Date.now()) sessionStorage.removeItem(name);
    if (!data || !Number.isFinite(data.expires) || data.expires <= Date.now() || data.scope !== scope) throw Error("搭配已失效，请从图库重新导入");
    sessionStorage.removeItem(name);
    return parseRecipe(data.recipe);
}
