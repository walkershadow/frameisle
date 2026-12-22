import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Position, ViewportTransform } from "@/types/canvas";
import { App, Button, Checkbox, Input, Select, Spin, Alert } from "antd";
import { useNavigate } from "react-router";
import { currentLocale, translate } from "@/i18n";
import { AppModal } from "@/components/ui/product/app-modal";
import { estimateGalleryMB, type PromptMode, type QuickDestination, parseRecipe, collections, galleryBase, receiveRecipe, referenceInfo, stageRecipe, takeRecipe, type Recipe, type Collection, type Reference } from "@/lib/reference-gallery";
import { getActiveUserScope } from "@/lib/user-scope";
import { workspacePath, workspaceTeamId } from "@/lib/workspace-routes";
import { fingerprint, importGallery, readShelf, saveRecipe, type GalleryProgress, type GalleryRetry, type GalleryImage, type Shelf } from "@/services/reference-gallery";
import { useCanvasStore, flushCanvasStorePersistence } from "@/stores/canvas/use-canvas-store";
import { useAssetStore, flushAssetStorePersistence } from "@/stores/use-asset-store";
import { createCanvasProjectWithRemoteSync, hasRemoteUserDataSyncSession } from "@/services/user-data-sync";
import { galleryWorkflow } from "@/lib/canvas/gallery-workflow";
import { getCanvasNodesBounds, viewportForBounds } from "@/lib/canvas/canvas-viewport";

type CanvasAction = "workflow" | "images" | "connect" | "apply";
type Action = CanvasAction | "quick" | "only" | "assets" | "new";
type Props = {
    canvasSpace?: { center: () => Position; viewport: ViewportTransform; container: HTMLDivElement | null };
    tab?: string;
    initialRecipe?: Recipe;
    ticket?: string;
    onClose: () => void;
    canvas?: (images: GalleryImage[], recipe: Recipe, action: CanvasAction, anchor?: Position) => void;
    target?: boolean;
    quick?: QuickDestination;
    limit?: number;
    onAssetsAdded?: (ids: string[]) => void;
};
function Thumbnail({ item }: { item: Reference }) {
    const { title, preview } = referenceInfo(item);
    return <img className="h-32 w-full rounded-lg object-contain" loading="lazy" alt={title} referrerPolicy="no-referrer" src={preview} />;
}
export default function ReferenceGalleryModal({ onClose, tab = "portrait", initialRecipe, ticket, canvas, canvasSpace, target, quick, limit, onAssetsAdded }: Props) {
    const { message } = App.useApp();
    const navigate = useNavigate();
    const projects = useCanvasStore((s) => s.projects);
    const [section, setSection] = useState<"gallery" | Collection | Shelf>(tab === "mixes" ? "mixes" : "gallery");
    const [shelves, setShelves] = useState<Record<Shelf, Recipe[]>>({ favorites: [], recent: [], mixes: [] });
    const [recipe, setRecipe] = useState<Recipe | undefined>(initialRecipe);
    const [base, setBase] = useState<Recipe>();
    const [connected, setConnected] = useState(false);
    const [unavailable, setUnavailable] = useState(false);
    const [chosen, setChosen] = useState<Reference[]>([]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const frame = useRef<HTMLIFrameElement>(null);
    const consumed = useRef("");
    const task = useRef<AbortController | null>(null);
    const scope = getActiveUserScope();
    const src = new URL(galleryBase);
    src.search = new URLSearchParams({
        embed: "frameisle",
        lang: currentLocale() === "zh-CN" ? "zh" : currentLocale() === "ja-JP" ? "ja" : "en",
        theme: document.documentElement.classList.contains("dark") ? "dark" : "light",
        tab,
        host: location.origin,
    }).toString();
    const replacementRef = useRef<{ recipe: Recipe; index: number } | undefined>(undefined);
    const report = (error: unknown) => setError(error instanceof Error ? error.message : translate("gallery.readError"));
    useEffect(() => {
        if (connected) return;
        const timer = setTimeout(() => setUnavailable(true), 12000);
        return () => clearTimeout(timer);
    }, [connected]);
    useEffect(() => {
        let active = true;
        Promise.all([readShelf("favorites"), readShelf("recent"), readShelf("mixes")])
            .then(([favorites, recent, mixes]) => {
                if (active) setShelves({ favorites, recent, mixes });
            })
            .catch(report);
        function listen(event: MessageEvent) {
            try {
                if (event.origin === src.origin && frame.current?.contentWindow === event.source && event.data === "frameisle.gallery.ready") {
                    setConnected(true);
                    return;
                }
                const next = receiveRecipe(event, frame.current?.contentWindow || null);
                if (next && !task.current) {
                    setBase(undefined);
                    setChosen([]);
                    setConnected(true);
                    setError("");
                    const replacing = replacementRef.current;
                    if (replacing) {
                        if (next.references.length !== 1) throw Error(translate("gallery.chooseReplacement"));
                        const updated = parseRecipe({ ...replacing.recipe, references: replacing.recipe.references.map((ref, i) => (i === replacing.index ? next.references[0] : ref)) });
                        setRecipe(updated);
                        setReplacement(undefined);
                        replacementRef.current = undefined;
                    } else setRecipe(next);
                }
            } catch (error) {
                report(error);
            }
        }
        window.addEventListener("message", listen);
        return () => {
            active = false;
            task.current?.abort();
            window.removeEventListener("message", listen);
        };
    }, [scope]);
    useEffect(() => {
        if (!ticket || ticket === consumed.current) return;
        consumed.current = ticket;
        try {
            setRecipe(takeRecipe(ticket, tab === "handoff" ? "handoff" : scope));
        } catch (error) {
            report(error);
        }
    }, [ticket, scope, tab]);
    const favorite = recipe && shelves.favorites.some((item) => fingerprint(item) === fingerprint(recipe));
    const [progress, setProgress] = useState<Record<number, GalleryProgress>>({});
    const [retryAction, setRetryAction] = useState<Action>();
    const [saving, setSaving] = useState(false);
    const [saveAssets, setSaveAssets] = useState(true);
    const [promptMode, setPromptMode] = useState<PromptMode>(quick?.prompt.trim() ? "appendPrompt" : "replace");
    const [replacement, setReplacement] = useState<{ recipe: Recipe; index: number }>();
    const [origin, setOrigin] = useState<Position>();
    const remembered = useRef<GalleryRetry>(new Map());
    const retryCacheKey = recipe && JSON.stringify([recipe.references, recipe.quality, recipe.mode]);
    useEffect(() => {
        remembered.current.clear();
        setRetryAction(undefined);
        setProgress({});
        setError("");
    }, [retryCacheKey]);
    const stop = () => {
        task.current?.abort();
    };
    const saved = recipe && shelves.mixes.some((item) => fingerprint(item) === fingerprint(recipe));
    function changeMix(item: Recipe, remove = false) {
        saveRecipe("mixes", item, remove)
            .then((mixes) => {
                setShelves((s) => ({ ...s, mixes }));
                if (!remove) message.success(translate("gallery.savedMix"));
            })
            .catch(report);
    }
    async function run(action: Action) {
        if (!recipe || task.current) return;
        const controller = new AbortController();
        const quickAction = action === "quick" || action === "only";
        const persist = action === "assets" || (quickAction && saveAssets);
        if (quickAction && (!quick || count > quick.limit)) return;
        task.current = controller;
        setBusy(true);
        setSaving(false);
        setProgress({});
        setError("");
        setRetryAction(undefined);
        const anchor = canvasSpace?.center();
        setOrigin(anchor);
        let importing = true;
        try {
            if (action === "new" && (!useCanvasStore.getState().hydrated || !hasRemoteUserDataSyncSession())) throw Error(translate("gallery.syncCanvas"));
            if (persist && !useAssetStore.getState().hydrated) throw Error(translate("gallery.syncAssets"));
            const images = await importGallery(recipe, controller.signal, (event) => setProgress((p) => ({ ...p, [event.index]: event })), remembered.current);
            controller.signal.throwIfAborted();
            importing = false;
            setSaving(true);
            if (scope !== getActiveUserScope()) throw Error(translate("gallery.changed"));
            if (images.some((i) => i.uploaded.pendingRemoteUpload)) message.warning(translate("gallery.pending"));
            let destination = "";
            if (persist) {
                const ids = images.map(({ title, uploaded }) => {
                    const { url, storageKey, width, height, bytes, mimeType } = uploaded;
                    const store = useAssetStore.getState();
                    const prior = store.assets.find((a) => a.kind === "image" && a.status !== "archived" && a.metadata?.source === "reference-gallery" && a.data.storageKey === storageKey);
                    if (prior) {
                        store.updateAsset(prior.id, { metadata: { ...prior.metadata, galleryRecipe: recipe } });
                        return prior.id;
                    }
                    return store.addAsset({
                        kind: "image",
                        title,
                        source: translate("gallery.title"),
                        tags: [translate("gallery.reference")],
                        status: "confirmed",
                        coverUrl: url,
                        data: { dataUrl: url, storageKey, width, height, bytes, mimeType },
                        metadata: { source: "reference-gallery", galleryRecipe: recipe },
                    });
                });
                await flushAssetStorePersistence();
                if (controller.signal.aborted || scope !== getActiveUserScope()) return;
                if (action === "assets") onAssetsAdded?.(ids);
                message.success(translate("gallery.added"));
            }
            if (action === "new") {
                const { nodes, connections } = galleryWorkflow(images, recipe, { x: 0, y: 0 }, "workflow");
                const bounds = getCanvasNodesBounds(nodes);
                if (!bounds) throw Error(translate("gallery.none"));
                const viewport = viewportForBounds(bounds, { width: window.innerWidth, height: window.innerHeight }, { padding: Math.min(112, window.innerWidth / 6) });
                const created = await createCanvasProjectWithRemoteSync(translate("gallery.mix") + " · " + images[0].title, undefined, { nodes, connections, viewport });
                if (created.syncError) message.warning(translate("gallery.local"));
                await flushCanvasStorePersistence();
                destination = workspacePath("/canvas/" + created.id);
            } else if (action === "quick" || action === "only") quick?.apply(images, recipe, promptMode, action === "only");
            else if (action !== "assets") canvas?.(images, recipe, action, anchor);
            if (controller.signal.aborted || scope !== getActiveUserScope()) return;
            await saveRecipe("recent", recipe).catch(() => message.warning(translate("gallery.unsaved")));
            if (controller.signal.aborted || scope !== getActiveUserScope()) return;
            if (destination) navigate(destination);
            else onClose();
        } catch (err) {
            if (!controller.signal.aborted) {
                report(err);
                if (importing) setRetryAction(action);
            }
        } finally {
            task.current = null;
            setBusy(false);
            setSaving(false);
        }
    }
    function transfer(path: string, mode?: "image" | "video") {
        if (!recipe) return;
        try {
            navigate(workspacePath(path) + "?gallery=" + stageRecipe(recipe, scope) + (mode ? "&galleryMode=" + mode : ""));
        } catch (err) {
            report(err);
        }
    }
    const count = recipe?.mode === "board" ? 1 : recipe?.references.length || 0;
    const details: Record<string, string> = { full: translate("gallery.full"), upper: translate("gallery.upper"), knee: translate("gallery.knee"), zh: translate("gallery.zh"), en: translate("gallery.en"), ja: translate("gallery.ja") };
    const completed = Object.values(progress).filter((entry) => entry.phase === "done").length;
    const total = (recipe?.references.length ?? 0) + (recipe?.mode === "board" ? 1 : 0);
    const status = busy && (
        <div role="status" className="flex flex-wrap items-center justify-center gap-3 p-2">
            <Spin size="small" />
            {translate("gallery.progress", { done: completed, total })}
            <progress max={total} value={completed} />
            {!saving && <Button onClick={stop}>{translate("gallery.cancelImport")}</Button>}
        </div>
    );
    // Pending cards are a separate layer, never part of the persisted or executable graph.
    if (canvasSpace && busy && recipe && origin) {
        const { viewport, container } = canvasSpace;
        const rect = container?.getBoundingClientRect();
        const left = (rect?.left || 0) + viewport.x + origin.x * viewport.k;
        const top = (rect?.top || 0) + viewport.y + origin.y * viewport.k;
        return createPortal(
            <div className="pointer-events-none fixed inset-0 z-50 overflow-hidden" data-canvas-no-zoom>
                <div className="absolute flex -translate-x-1/2 -translate-y-1/2 gap-2" style={{ left, top }}>
                    {recipe.references.map((ref, i) => (
                        <div key={i} className="w-32 rounded-xl border border-dashed border-[var(--border-default)] bg-[var(--bg-secondary)] p-2 text-center text-xs text-[var(--text-primary)] shadow">
                            <Thumbnail item={ref} />
                            {i + 1} · {translate("gallery." + (progress[i]?.phase || "waiting"))}
                        </div>
                    ))}
                </div>
                <div className="pointer-events-auto absolute bottom-16 left-1/2 -translate-x-1/2 rounded-lg bg-[var(--bg-secondary)] text-[var(--text-primary)] shadow">{status}</div>
            </div>,
            document.body,
        );
    }
    return (
        <AppModal
            open
            centered
            flush
            title={null}
            footer={null}
            width="min(1140px,96vw)"
            onCancel={() => {
                if (!busy) onClose();
            }}
            closable={!busy}
        >
            <div className="flex h-[84dvh] flex-col gap-3 p-5 text-[var(--text-primary)]" data-canvas-no-zoom data-canvas-wheel-scroll>
                <header className="flex flex-wrap items-center gap-2 pr-8">
                    <strong className="mr-3 text-lg">{translate("gallery.title")}</strong>
                    {recipe ? (
                        <Button
                            disabled={busy}
                            onClick={() => {
                                setRecipe(undefined);
                                setBase(undefined);
                                setChosen([]);
                                setError("");
                            }}
                        >
                            {translate("gallery.back")}
                        </Button>
                    ) : (
                        <>
                            {Object.entries({
                                gallery: "AI Girls Gallery",
                                ...Object.fromEntries(Object.entries(collections).map(([id, c]) => [id, translate(c.label)])),
                                favorites: translate("gallery.favorites"),
                                recent: translate("gallery.recent"),
                                mixes: translate("gallery.mixes"),
                            }).map(([id, label]) => (
                                <Button
                                    key={id}
                                    disabled={!!replacement && id !== "gallery"}
                                    aria-pressed={id === section}
                                    variant={id === section ? "filled" : "text"}
                                    color={id === section ? "primary" : "default"}
                                    onClick={() => {
                                        setSection(id as typeof section);
                                        setError("");
                                    }}
                                >
                                    {label}
                                </Button>
                            ))}
                        </>
                    )}
                </header>
                {replacement && (
                    <Alert
                        type="info"
                        title={translate("gallery.chooseReplacement")}
                        action={
                            <Button
                                onClick={() => {
                                    setRecipe(replacement.recipe);
                                    setReplacement(undefined);
                                    replacementRef.current = undefined;
                                }}
                            >
                                {translate("gallery.cancelReplace")}
                            </Button>
                        }
                    />
                )}
                {error && <Alert type="error" showIcon action={retryAction && <Button onClick={() => run(retryAction)}>{translate("gallery.retry")}</Button>} title={error} closable onClose={() => setError("")} />}
                {!recipe && section === "gallery" && !connected && unavailable && <Alert type="warning" title={translate("gallery.offline")} />}
                <div className="min-h-0 flex-1" hidden={!!recipe || section !== "gallery"}>
                    <iframe ref={frame} title="AI Girls Gallery" className="h-full w-full border-0" sandbox="allow-scripts allow-same-origin allow-downloads allow-popups allow-popups-to-escape-sandbox" referrerPolicy="no-referrer" src={src.href} />
                </div>
                {recipe ? (
                    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto">
                        <div className="flex flex-wrap items-center gap-3">
                            <strong>
                                {recipe.mode === "board" ? translate("gallery.board") : translate("gallery.multi")} · {translate("gallery.images", { count: recipe.references.length })}
                            </strong>
                            {[recipe.aspect, recipe.angle, recipe.framing, recipe.language]
                                .map((value) => value && (details[value] || value))
                                .filter(Boolean)
                                .join(" · ")}
                            <Button
                                disabled={busy || recipe.references.length >= 8}
                                onClick={() => {
                                    setBase(recipe);
                                    setChosen(recipe.references);
                                    setSection("scene");
                                    setRecipe(undefined);
                                }}
                            >
                                {translate("gallery.append")}
                            </Button>
                            {recipe.references.length > 1 && (
                                <Button disabled={busy} onClick={() => setRecipe({ ...recipe, mode: recipe.mode === "board" ? "multi" : "board" })}>
                                    {recipe.mode === "board" ? translate("gallery.switch") : translate("gallery.combine")}
                                </Button>
                            )}
                            <Button
                                aria-pressed={!!favorite}
                                disabled={busy}
                                onClick={() =>
                                    saveRecipe("favorites", recipe, !!favorite)
                                        .then((favorites) => setShelves((s) => ({ ...s, favorites })))
                                        .catch(report)
                                }
                            >
                                {favorite ? translate("gallery.unfavorite") : translate("gallery.favorite")}
                            </Button>
                        </div>
                        <div className="flex flex-wrap justify-center gap-3">
                            {recipe.references.map((item, i) => (
                                <figure key={i} className="w-40 text-center">
                                    <Thumbnail item={item} />
                                    <figcaption>
                                        {i + 1}. {referenceInfo(item).title}
                                    </figcaption>
                                    {progress[i] && (
                                        <small title={progress[i].timing ? translate("gallery.timing", { fetch: progress[i].timing?.fetchMs, process: progress[i].timing?.processMs, store: progress[i].timing?.storeMs }) : undefined}>
                                            {translate("gallery." + (progress[i].cached ? "cached" : progress[i].phase))} · {progress[i].ms ?? "…"} ms
                                        </small>
                                    )}
                                    <Button
                                        size="small"
                                        disabled={busy}
                                        type="text"
                                        onClick={() => {
                                            replacementRef.current = { recipe, index: i };
                                            setReplacement(replacementRef.current);
                                            setSection("gallery");
                                            setRecipe(undefined);
                                        }}
                                    >
                                        {translate("gallery.replaceImage")}
                                    </Button>
                                    {recipe.references.length > 1 && (
                                        <Button type="text" size="small" disabled={busy} onClick={() => setRecipe({ ...recipe, references: recipe.references.filter((_, index) => index !== i) })}>
                                            {translate("gallery.remove")}
                                        </Button>
                                    )}
                                </figure>
                            ))}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <Input
                                className="max-w-64"
                                aria-label={translate("gallery.mixName")}
                                placeholder={translate("gallery.mixName")}
                                maxLength={80}
                                value={recipe.name || ""}
                                disabled={busy}
                                onChange={(e) => setRecipe({ ...recipe, name: e.target.value })}
                            />
                            <Button disabled={busy || saved} onClick={() => changeMix(recipe)}>
                                {translate("gallery.saveMix")}
                            </Button>
                            <span>{translate("gallery.quality")}</span>
                            <Select
                                disabled={busy}
                                aria-label={translate("gallery.quality")}
                                value={recipe.quality || "hd"}
                                options={["fast", "hd", "original"].map((value) => ({ label: translate("gallery." + value), value }))}
                                onChange={(quality) => setRecipe({ ...recipe, quality })}
                            />
                            <span className="text-xs">{translate("gallery.estimated", { size: estimateGalleryMB(recipe) })}</span>
                            <p className="text-xs text-[var(--text-secondary)]">
                                {translate("gallery.qualityHint")} {recipe.mode === "board" && translate("gallery.boardCost")}
                            </p>
                        </div>
                        <label>
                            {translate("gallery.prompt")}
                            <Input.TextArea disabled={busy} rows={6} maxLength={16000} value={recipe.prompt} onChange={(e) => setRecipe({ ...recipe, prompt: e.target.value })} />
                        </label>
                        <p className="text-sm text-[var(--text-secondary)]">{translate("gallery.notice")}</p>
                        {quick && (
                            <div className="flex flex-wrap items-center gap-3">
                                <Checkbox disabled={busy} checked={saveAssets} onChange={(e) => setSaveAssets(e.target.checked)}>
                                    {translate("gallery.alsoSave")}
                                </Checkbox>
                                {quick.prompt.trim() && recipe.prompt.trim() && (
                                    <>
                                        <span>{translate("gallery.promptMode")}</span>
                                        <Select
                                            aria-label={translate("gallery.promptMode")}
                                            disabled={busy}
                                            value={promptMode}
                                            options={["keep", "appendPrompt", "replace"].map((value) => ({ label: translate("gallery." + value), value }))}
                                            onChange={setPromptMode}
                                        />
                                    </>
                                )}
                            </div>
                        )}
                        {limit !== undefined && count > limit && <Alert type="warning" title={quick ? translate("gallery.remaining", { count: limit }) : translate("gallery.single")} />}
                        {status}
                        <div className="mt-auto flex flex-wrap justify-end gap-2">
                            {busy ? null : canvas ? (
                                <>
                                    <Button onClick={() => run("images")}>{translate("gallery.insert")}</Button>
                                    {target && (
                                        <Button type="primary" onClick={() => run("connect")}>
                                            {translate("gallery.connect")}
                                        </Button>
                                    )}
                                    {target && recipe.prompt.trim() && <Button onClick={() => run("apply")}>{translate("gallery.apply")}</Button>}
                                    <Button type={target ? "default" : "primary"} onClick={() => run("workflow")}>
                                        {translate("gallery.workflow")}
                                    </Button>
                                </>
                            ) : quick ? (
                                <>
                                    <Button onClick={() => run("assets")}>{translate("gallery.savedOnly")}</Button>
                                    <Button disabled={count > quick.limit} onClick={() => run("only")}>
                                        {translate("gallery.imagesOnly")}
                                    </Button>
                                    <Button type="primary" disabled={count > quick.limit} onClick={() => run("quick")}>
                                        {translate("gallery.withPrompt")}
                                    </Button>
                                </>
                            ) : onAssetsAdded ? (
                                <Button type="primary" disabled={limit !== undefined && count > limit} onClick={() => run("assets")}>
                                    {translate("gallery.pick")}
                                </Button>
                            ) : (
                                <>
                                    <Button onClick={() => run("assets")}>{translate("gallery.assets")}</Button>
                                    {!workspaceTeamId && (
                                        <>
                                            <Button onClick={() => transfer("/create", "image")}>{translate("gallery.imageUse")}</Button>
                                            <Button onClick={() => transfer("/create", "video")}>{translate("gallery.videoUse")}</Button>
                                        </>
                                    )}
                                    <Select
                                        className="min-w-48"
                                        placeholder={translate("gallery.existing")}
                                        showSearch
                                        optionFilterProp="label"
                                        options={projects.map((p) => ({ label: p.title, value: p.id }))}
                                        onChange={(id) => transfer("/canvas/" + id)}
                                    />
                                    <Button type="primary" onClick={() => run("new")}>
                                        {translate("gallery.create")}
                                    </Button>
                                </>
                            )}
                        </div>
                    </div>
                ) : section === "favorites" || section === "recent" || section === "mixes" ? (
                    <div className="flex-1 overflow-auto">
                        {section === "mixes" && <p className="text-xs text-[var(--text-secondary)]">{translate("gallery.mixHint")}</p>}
                        {!shelves[section].length && <p className="p-12 text-center">{translate("gallery.empty")}</p>}
                        {shelves[section].map((item, i) => (
                            <div className="flex items-center gap-2 border-b border-[var(--border-default)]" key={fingerprint(item)}>
                                <button
                                    className="flex min-w-0 flex-1 items-center gap-4 p-3 text-left"
                                    onClick={() => {
                                        setRecipe(item);
                                        setReplacement(undefined);
                                        replacementRef.current = undefined;
                                    }}
                                >
                                    <span className="w-32 shrink-0">
                                        <Thumbnail item={item.references[0]} />
                                    </span>
                                    <span className="line-clamp-3">
                                        {item.name && <strong>{item.name} · </strong>}
                                        {translate("gallery.images", { count: item.references.length })} · {item.prompt || referenceInfo(item.references[0]).title}
                                    </span>
                                </button>
                                {section === "mixes" && (
                                    <Button type="text" onClick={() => changeMix(item, true)}>
                                        {translate("gallery.remove")}
                                    </Button>
                                )}
                            </div>
                        ))}
                    </div>
                ) : section !== "gallery" ? (
                    <>
                        <div className="grid flex-1 auto-rows-min grid-cols-2 gap-4 overflow-auto sm:grid-cols-4">
                            {Object.entries(collections[section].items).map(([id, labelKey]) => {
                                const item = { site: section, id };
                                const active = chosen.some((r) => r.id === id);
                                return (
                                    <button
                                        key={id}
                                        aria-pressed={active}
                                        className="rounded-lg p-2 hover:bg-[var(--bg-secondary)] aria-pressed:ring-2"
                                        onClick={() => setChosen(active ? chosen.filter((r) => r.id !== id) : [...chosen, item])}
                                        disabled={!active && chosen.length >= 8}
                                    >
                                        <Thumbnail item={item} />
                                        {active ? "✓ " : ""}
                                        {translate(labelKey)}
                                    </button>
                                );
                            })}
                        </div>
                        <div className="flex items-center justify-end gap-3">
                            FrameIsle · {translate("gallery.selected")} {chosen.length}/8
                            <Button
                                onClick={() => {
                                    setChosen([]);
                                    setBase(undefined);
                                }}
                            >
                                {translate("gallery.clear")}
                            </Button>
                            <Button type="primary" disabled={!chosen.length} onClick={() => setRecipe({ prompt: "", mode: "multi", ...base, references: chosen })}>
                                {translate("gallery.preview")}
                            </Button>
                        </div>
                    </>
                ) : (
                    <a href={galleryBase} target="_blank" rel="noreferrer">
                        {translate("gallery.external")}
                    </a>
                )}
            </div>
        </AppModal>
    );
}
