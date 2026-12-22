import { translate } from "@/i18n";
export const galleryBase = (import.meta.env.DEV && import.meta.env.VITE_REFERENCE_GALLERY_URL) || "https://walkershadow.github.io/ai-girls-gallery/";
export const galleryOrigin = new URL(galleryBase).origin;

const remote = {
    portrait: ["gallery.portrait", "https://ai-portrait-gallery.pages.dev/img/full/"],
    costume: ["gallery.costume", "https://ai-costume-gallery.pages.dev/png/"],
    pose: ["gallery.pose", "https://ai-pose-gallery.pages.dev/img/"],
    depth: ["gallery.depth", "https://ai-pose-depth-gallery.pages.dev/img/"],
} as const;
export const collections = {
    scene: { label: "gallery.scene", items: { "rural-life": "gallery.rural", "urban-live-action": "gallery.urban", "space-opera": "gallery.space", "palace-hanfu": "gallery.palace" } },
    composition: {
        label: "gallery.composition",
        items: { "real-life": "gallery.real", "period-live-action": "gallery.period", "sweet-romance": "gallery.romance", "nature-healing": "gallery.nature" },
    },
    lighting: { label: "gallery.lighting", items: { "film-noir": "gallery.noir", "cyberpunk-neon": "gallery.neon", "retro-hong-kong": "gallery.retro", "suspense-noir": "gallery.suspense" } },
    style: {
        label: "gallery.style",
        items: {
            watercolor: "gallery.watercolor",
            "clay-stop-motion": "gallery.clay",
            "ink-narrative": "gallery.ink",
            "chinese-2d": "gallery.animation",
            "woodcut-print": "gallery.woodcut",
            "ukiyo-e": "gallery.ukiyo",
        },
    },
} as const;
export type Collection = keyof typeof collections;
export type Reference = { site: keyof typeof remote | Collection; id: string };
export type GalleryQuality = "fast" | "hd" | "original";
export type Recipe = { quality?: GalleryQuality; name?: string; references: Reference[]; prompt: string; aspect?: string; mode: "board" | "multi"; language?: string; framing?: string; angle?: string };
export type PromptMode = "keep" | "appendPrompt" | "replace";
export type QuickDestination = {
    prompt: string;
    limit: number;
    apply: (images: import("@/services/reference-gallery").GalleryImage[], recipe: Recipe, mode: PromptMode, imagesOnly: boolean) => void;
};
export function mergeGalleryPrompt(current: string, incoming: string, mode: PromptMode) {
    if (!incoming.trim() || mode === "keep") return current;
    return mode === "appendPrompt" && current.trim() ? [current, incoming].join("\n\n") : incoming;
}
export function estimateGalleryMB(recipe: Recipe) {
    const mb: Record<string, number> = { portrait: recipe.quality === "original" ? 3.24 : recipe.quality === "fast" ? 0.1 : 0.35, costume: recipe.quality === "original" ? 1 : 0.08, pose: recipe.quality === "fast" ? 0.07 : 0.45, depth: 0.1 };
    return (recipe.references.reduce((sum, r) => sum + (mb[r.site] ?? 0.18), 0) + (recipe.mode === "board" ? 0.35 : 0)).toFixed(1);
}
export function referenceInfo({ site, id }: Reference) {
    if (typeof site !== "string" || typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(id)) throw Error(translate("gallery.invalidId"));
    if (Object.hasOwn(remote, site)) {
        const [name, path] = remote[site as keyof typeof remote];
        const thumb = site === "portrait" ? "img/thumb/" : "thumbs/";
        return { title: translate(name) + " " + id, url: path + id + ".png", preview: galleryBase + site + "/" + thumb + id + (site === "pose" || site === "depth" ? ".jpg" : ".webp") };
    }
    if (Object.hasOwn(collections, site)) {
        const items: Record<string, string> = collections[site as Collection].items;
        if (Object.hasOwn(items, id)) {
            const url = "/short-drama-styles/" + id + ".jpg";
            return { title: translate(items[id]), url, preview: url };
        }
    }
    throw Error(translate("gallery.unknown"));
}
export function parseRecipe(value: unknown): Recipe {
    const data = value as Recipe;
    if (!Array.isArray(data?.references) || !data.references.length || data.references.length > 8 || typeof data.prompt !== "string" || data.prompt.length > 16000 || !["multi", "board"].includes(data.mode)) throw Error(translate("gallery.invalid"));
    if (data.aspect !== undefined && (typeof data.aspect !== "string" || !["3:4", "2:3", "4:5", "9:16", "1:1"].includes(data.aspect))) throw Error(translate("gallery.aspect"));
    const references = data.references.map((entry) => {
        if (!entry || typeof entry !== "object") throw Error(translate("gallery.invalidReference"));
        const { site, id } = entry;
        referenceInfo({ site, id });
        return { site, id };
    });
    if (new Set(references.map((r) => r.site + "/" + r.id)).size !== references.length) throw Error(translate("gallery.duplicate"));
    const label = (s: unknown) => (typeof s === "string" ? s.slice(0, 32) : undefined);
    return {
        ...(typeof data.name === "string" && data.name.trim() ? { name: data.name.trim().slice(0, 80) } : {}),
        ...(["fast", "hd", "original"].includes(data.quality || "") ? { quality: data.quality } : {}),
        references,
        prompt: data.prompt,
        aspect: data.aspect,
        mode: data.mode,
        language: label(data.language),
        angle: label(data.angle),
        framing: label(data.framing),
    };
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
    if (!data || !Number.isFinite(data.expires) || data.expires <= Date.now() || data.scope !== scope) throw Error(translate("gallery.expired"));
    sessionStorage.removeItem(name);
    return parseRecipe(data.recipe);
}
