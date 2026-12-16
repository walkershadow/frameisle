import { translate } from "@/i18n";
import localforage from "localforage";
import { assertCurrentUserSession, captureUserSession, scopedStorageKey } from "@/lib/user-scope";
import { parseRecipe, referenceInfo, type Recipe, type Reference } from "@/lib/reference-gallery";
import { uploadImage, type UploadedImage } from "@/services/image-storage";
import { getResourceAccess, resourceFileUrl, resourceIdFromStorageKey } from "@/services/api/resources";

const library = localforage.createInstance({ name: "yingce", storeName: "reference_gallery" });
export type Shelf = "favorites" | "recent";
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
async function board(images: Blob[]) {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error(translate("gallery.browser"));
    const frames: ImageBitmap[] = [];
    try {
        for (const image of images) frames.push(await createImageBitmap(image, { resizeHeight: 1024 }));
        canvas.width = frames.reduce((width, frame) => width + frame.width + 16, 32);
        if (canvas.width > 16384) throw Error(translate("gallery.wide"));
        canvas.height = 1072;
        ctx.fillStyle = "white";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        let x = 24;
        frames.forEach((frame, i) => {
            ctx.drawImage(frame, x, 24);
            ctx.fillStyle = "rgba(20,20,24,.78)";
            ctx.beginPath();
            ctx.arc(x + 44, 68, 28, 0, 2 * Math.PI);
            ctx.fill();
            ctx.fillStyle = "white";
            ctx.font = "700 30px system-ui";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(String(i + 1), x + 44, 69);
            x += frame.width + 16;
        });
        return await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(Error(translate("gallery.boardFailed")))), "image/png"));
    } finally {
        frames.forEach((frame) => frame.close());
    }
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
export async function importGallery(recipe: Recipe, signal: AbortSignal) {
    const session = captureUserSession();
    if (session.userId === "guest") throw Error(translate("gallery.login"));
    const refs = parseRecipe(recipe).references;
    const abort = AbortSignal.any([session.signal, signal]);
    const blobs = await Promise.all(refs.map((ref) => download(ref, abort)));
    const files = recipe.mode === "board" ? [await board(blobs)] : blobs;
    const result: GalleryImage[] = [];
    for (const [index, blob] of files.entries()) {
        abort.throwIfAborted();
        assertCurrentUserSession(session);
        const uploaded = await storeReference(blob, session, abort);
        assertCurrentUserSession(session);
        abort.throwIfAborted();
        result.push({ title: recipe.mode === "board" ? translate("gallery.boardTitle") : referenceInfo(refs[index]).title, uploaded });
    }
    return result;
}
