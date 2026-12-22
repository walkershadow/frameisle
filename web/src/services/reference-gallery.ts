import { translate } from "@/i18n";
import localforage from "localforage";
import { assertCurrentUserSession, captureUserSession, scopedStorageKey } from "@/lib/user-scope";
import { collections, parseRecipe, referenceInfo, type Recipe, type Reference } from "@/lib/reference-gallery";
import { uploadImage, type UploadedImage } from "@/services/image-storage";
import { importGalleryResource, resourceStorageKey, type GalleryTiming, getResourceAccess, resourceFileUrl, resourceIdFromStorageKey } from "@/services/api/resources";

const library = localforage.createInstance({ name: "yingce", storeName: "reference_gallery" });
export type Shelf = "favorites" | "recent" | "mixes";
export const fingerprint = (recipe: Recipe) => JSON.stringify(parseRecipe(recipe));
export async function readShelf(shelf: Shelf) {
    const data = await library.getItem<Recipe[]>(scopedStorageKey("gallery:" + shelf));
    return (data || []).map(parseRecipe);
}
export async function saveRecipe(shelf: Shelf, recipe: Recipe, remove = false) {
    const session = captureUserSession();
    if (session.userId === "guest") throw Error(translate("gallery.login"));
    const next = (await readShelf(shelf)).filter((item) => fingerprint(item) !== fingerprint(recipe));
    assertCurrentUserSession(session);
    if (!remove) next.unshift(parseRecipe(recipe));
    if (shelf === "recent") next.splice(30);
    await library.setItem(scopedStorageKey("gallery:" + shelf), next);
    assertCurrentUserSession(session);
    return next;
}
async function download(ref: Reference, signal: AbortSignal) {
    const { url, title } = referenceInfo(ref);
    const response = await fetch(url, { credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", signal: AbortSignal.any([signal, AbortSignal.timeout(45000)]) }).catch(() => {
        throw Error(title + translate("gallery.unavailable"));
    });
    if (!response.ok || Number(response.headers.get("content-length")) > 25000000) throw Error(title + translate("gallery.download"));
    const blob = await response.blob();
    if (!/^image\/(png|webp|jpeg)$/.test(blob.type) || blob.size > 25000000) throw Error(title + translate("gallery.unsupported"));
    return blob;
}
export type GalleryImage = { title: string; uploaded: UploadedImage };
// Only store resource identities. Never reuse a signed URL or a deleted resource.
async function storeReference(blob: Blob, session: ReturnType<typeof captureUserSession>, signal: AbortSignal) {
    const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
    const hash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
    const key = scopedStorageKey("import:" + hash, session.scope);
    const saved = await library.getItem<Omit<UploadedImage, "url">>(key).catch(() => null);
    signal.throwIfAborted();
    assertCurrentUserSession(session);
    if (saved) {
        const access = await getResourceAccess(saved.storageKey, "display", "original", "", { forceRefresh: true }).catch(() => null);
        if (access?.url) return { ...saved, url: resourceFileUrl(resourceIdFromStorageKey(saved.storageKey)) };
    }
    signal.throwIfAborted();
    assertCurrentUserSession(session);
    const uploaded = await uploadImage(blob);
    if (!uploaded.pendingRemoteUpload) {
        const { storageKey, width, height, bytes, mimeType } = uploaded;
        await library.setItem(key, { storageKey, width, height, bytes, mimeType }).catch(() => undefined);
    }
    return uploaded;
}
export type GalleryProgress = { index: number; phase: "fetching" | "done" | "error"; cached?: boolean; ms?: number; timing?: GalleryTiming; error?: string };
export type GalleryRetry = Map<string, GalleryImage>;
export async function importGallery(input: Recipe, signal: AbortSignal, progress?: (event: GalleryProgress) => void, retry: GalleryRetry = new Map()) {
    const session = captureUserSession();
    if (session.userId === "guest") throw Error(translate("gallery.login"));
    const recipe = parseRecipe(input),
        refs = recipe.references,
        quality = recipe.quality || "hd";
    const abort = AbortSignal.any([session.signal, signal]);
    const results: GalleryImage[] = new Array(refs.length);
    let cursor = 0;
    const errors: string[] = [];
    async function load(index: number, ref?: Reference) {
        abort.throwIfAborted();
        const title = ref ? referenceInfo(ref).title : translate("gallery.boardTitle");
        const ids = ref ? undefined : results.map((image) => resourceIdFromStorageKey(image.uploaded.storageKey));
        const key = JSON.stringify([session.scope, ref, ids, quality]);
        const previous = retry.get(key);
        if (previous) {
            progress?.({ index, phase: "done", cached: true, ms: 0 });
            return previous;
        }
        const start = performance.now();
        progress?.({ index, phase: "fetching" });
        let image: GalleryImage,
            cached = false,
            timing: GalleryTiming | undefined;
        try {
            if (ref && Object.hasOwn(collections, ref.site)) {
                const blob = await download(ref, abort);
                image = { title, uploaded: await storeReference(blob, session, abort) };
            } else {
                if (ids?.some((id) => !id)) throw Error(translate("gallery.pending"));
                const reply = await importGalleryResource(ref ? { site: ref.site, id: ref.id, quality } : { site: "board", resources: ids, quality }, abort);
                const r = reply.resource;
                cached = reply.cached;
                timing = { fetchMs: reply.fetchMs, processMs: reply.processMs, storeMs: reply.storeMs, totalMs: reply.totalMs };
                if (!r?.id || r.kind !== "image" || r.status !== "ready" || !r.width || !r.height) throw Error(translate("gallery.invalidReference"));
                image = { title, uploaded: { storageKey: resourceStorageKey(r.id), url: resourceFileUrl(r.id), width: r.width, height: r.height, bytes: r.size, mimeType: r.mimeType } };
            }
            abort.throwIfAborted();
            assertCurrentUserSession(session);
            if (!image.uploaded.pendingRemoteUpload) retry.set(key, image);
            progress?.({ index, phase: "done", cached, ms: Math.round(performance.now() - start), timing });
            return image;
        } catch (err) {
            abort.throwIfAborted();
            const error = title + " · " + (err instanceof Error ? err.message : translate("gallery.failed"));
            progress?.({ index, phase: "error", error });
            throw Error(error);
        }
    }
    async function worker() {
        while (cursor < refs.length) {
            abort.throwIfAborted();
            const index = cursor++;
            try {
                results[index] = await load(index, refs[index]);
            } catch (e) {
                abort.throwIfAborted();
                errors.push(e instanceof Error ? e.message : translate("gallery.failed"));
            }
        }
    }
    await Promise.all(Array.from({ length: Math.min(3, refs.length) }, worker));
    abort.throwIfAborted();
    if (errors.length) throw Error(errors.join(" · "));
    return recipe.mode === "board" ? [await load(refs.length)] : results;
}
