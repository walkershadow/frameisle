import { useEffect, useRef, useState } from "react";
import { App, Button, Input, Select, Spin, Alert } from "antd";
import { useNavigate } from "react-router";
import { currentLocale } from "@/i18n";
import { AppModal } from "@/components/ui/product/app-modal";
import { collections, galleryBase, receiveRecipe, referenceInfo, stageRecipe, takeRecipe, type Recipe, type Collection, type Reference } from "@/lib/reference-gallery";
import { getActiveUserScope } from "@/lib/user-scope";
import { workspacePath, workspaceTeamId } from "@/lib/workspace-routes";
import { fingerprint, importGallery, readShelf, saveRecipe, type GalleryImage, type Shelf } from "@/services/reference-gallery";
import { useCanvasStore, flushCanvasStorePersistence } from "@/stores/canvas/use-canvas-store";
import { useAssetStore, flushAssetStorePersistence } from "@/stores/use-asset-store";
import { createCanvasProjectWithRemoteSync, hasRemoteUserDataSyncSession } from "@/services/user-data-sync";
import { galleryWorkflow } from "@/lib/canvas/gallery-workflow";
import { getCanvasNodesBounds, viewportForBounds } from "@/lib/canvas/canvas-viewport";

type Props = {
    tab?: string;
    ticket?: string;
    onClose: () => void;
    canvas?: (images: GalleryImage[], recipe: Recipe, action: "workflow" | "images" | "connect") => void;
    target?: boolean;
    quick?: (images: GalleryImage[], recipe: Recipe) => void;
    limit?: number;
};
function Thumbnail({ item }: { item: Reference }) {
    const { title, preview, url } = referenceInfo(item);
    return (
        <img
            className="h-32 w-full rounded-lg object-contain"
            loading="lazy"
            alt={title}
            referrerPolicy="no-referrer"
            src={preview}
            onError={(e) => {
                if (e.currentTarget.getAttribute("src") !== url) e.currentTarget.src = url;
            }}
        />
    );
}
export default function ReferenceGalleryModal({ onClose, tab = "portrait", ticket, canvas, target, quick, limit }: Props) {
    const { message } = App.useApp();
    const navigate = useNavigate();
    const projects = useCanvasStore((s) => s.projects);
    const [section, setSection] = useState<"gallery" | Collection | Shelf>("gallery");
    const [shelves, setShelves] = useState<Record<Shelf, Recipe[]>>({ favorites: [], recent: [] });
    const [recipe, setRecipe] = useState<Recipe>();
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
    src.search = new URLSearchParams({ embed: "frameisle", lang: currentLocale() === "zh-CN" ? "zh" : "en", theme: document.documentElement.classList.contains("dark") ? "dark" : "light", tab, host: location.origin }).toString();
    const report = (error: unknown) => setError(error instanceof Error ? error.message : "无法读取图库，请重试");
    useEffect(() => {
        if (connected) return;
        const timer = setTimeout(() => setUnavailable(true), 12000);
        return () => clearTimeout(timer);
    }, [connected]);
    useEffect(() => {
        let active = true;
        Promise.all([readShelf("favorites"), readShelf("recent")])
            .then(([favorites, recent]) => {
                if (active) setShelves({ favorites, recent });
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
                    setRecipe(next);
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
    async function run(action: "images" | "connect" | "workflow" | "assets" | "quick" | "new") {
        if (!recipe || task.current) return;
        const controller = new AbortController();
        task.current = controller;
        setBusy(true);
        setError("");
        try {
            if (action === "new" && (!useCanvasStore.getState().hydrated || !hasRemoteUserDataSyncSession())) throw Error("画布正在同步，请稍后重试");
            if (action === "assets" && !useAssetStore.getState().hydrated) throw Error("素材正在同步，请稍后重试");
            const images = await importGallery(recipe, controller.signal);
            controller.signal.throwIfAborted();
            if (scope !== getActiveUserScope()) throw Error("账号已切换");
            if (images.some((image) => image.uploaded.pendingRemoteUpload)) message.warning("部分图片仅缓存到本机，等待上传");
            let destination = "";
            if (action === "assets") {
                for (const { title, uploaded } of images) {
                    const { url, storageKey, width, height, bytes, mimeType } = uploaded;
                    useAssetStore
                        .getState()
                        .addAsset({ kind: "image", title, source: "灵感图库", tags: ["参考图"], status: "confirmed", coverUrl: url, data: { dataUrl: url, storageKey, width, height, bytes, mimeType }, metadata: { source: "reference-gallery" } });
                }
                await flushAssetStorePersistence();
                message.success("已加入本地素材库");
            } else if (action === "new") {
                const { nodes, connections } = galleryWorkflow(images, recipe, { x: 0, y: 0 }, "workflow");
                const bounds = getCanvasNodesBounds(nodes);
                if (!bounds) throw Error("没有可导入的参考图");
                const viewport = viewportForBounds(bounds, { width: window.innerWidth, height: window.innerHeight }, { padding: Math.min(112, window.innerWidth / 6) });
                const created = await createCanvasProjectWithRemoteSync("灵感搭配 · " + images[0].title, undefined, { nodes, connections, viewport });
                if (created.syncError) message.warning("画布仅保存到本机，等待同步");
                await flushCanvasStorePersistence();
                destination = workspacePath("/canvas/" + created.id);
            } else if (action === "quick") quick?.(images, recipe);
            else canvas?.(images, recipe, action);
            if (controller.signal.aborted || scope !== getActiveUserScope()) return;
            await saveRecipe("recent", recipe).catch(() => message.warning("最近使用记录未保存"));
            if (controller.signal.aborted || scope !== getActiveUserScope()) return;
            if (destination) navigate(destination);
            else onClose();
        } catch (err) {
            if (!controller.signal.aborted) report(err);
        } finally {
            task.current = null;
            setBusy(false);
        }
    }
    function transfer(path: string) {
        if (!recipe) return;
        try {
            navigate(workspacePath(path) + "?gallery=" + stageRecipe(recipe, scope));
        } catch (err) {
            report(err);
        }
    }
    const count = recipe?.mode === "board" ? 1 : recipe?.references.length || 0;
    const details: Record<string, string> = { full: "全身", upper: "半身", knee: "膝上", zh: "中文", en: "英文", ja: "日文" };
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
                    <strong className="mr-3 text-lg">灵感图库</strong>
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
                            返回图库
                        </Button>
                    ) : (
                        <>
                            {Object.entries({ gallery: "AI Girls Gallery", ...Object.fromEntries(Object.entries(collections).map(([id, c]) => [id, c.label])), favorites: "我的收藏", recent: "最近使用" }).map(([id, label]) => (
                                <Button
                                    key={id}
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
                {error && <Alert type="error" showIcon title={error} closable onClose={() => setError("")} />}
                {!recipe && section === "gallery" && !connected && unavailable && <Alert type="warning" title="尚未连接到图库。请检查网络及两端版本，或使用其他分类。" />}
                <div className="min-h-0 flex-1" hidden={!!recipe || section !== "gallery"}>
                    <iframe ref={frame} title="AI Girls Gallery" className="h-full w-full border-0" sandbox="allow-scripts allow-same-origin allow-downloads allow-popups allow-popups-to-escape-sandbox" referrerPolicy="no-referrer" src={src.href} />
                </div>
                {recipe ? (
                    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto">
                        <div className="flex flex-wrap items-center gap-3">
                            <strong>
                                {recipe.mode === "board" ? "编号参考板" : "多图参考"} · {recipe.references.length} 张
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
                                追加场景或风格
                            </Button>
                            {recipe.references.length > 1 && (
                                <Button disabled={busy} onClick={() => setRecipe({ ...recipe, mode: recipe.mode === "board" ? "multi" : "board" })}>
                                    {recipe.mode === "board" ? "切换为多图" : "合成编号参考板"}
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
                                {favorite ? "取消收藏" : "收藏搭配"}
                            </Button>
                        </div>
                        <div className="flex flex-wrap justify-center gap-3">
                            {recipe.references.map((item, i) => (
                                <figure key={i} className="w-40 text-center">
                                    <Thumbnail item={item} />
                                    <figcaption>
                                        {i + 1}. {referenceInfo(item).title}
                                    </figcaption>
                                    {recipe.references.length > 1 && (
                                        <Button type="text" size="small" disabled={busy} onClick={() => setRecipe({ ...recipe, references: recipe.references.filter((_, index) => index !== i) })}>
                                            移除
                                        </Button>
                                    )}
                                </figure>
                            ))}
                        </div>
                        <label>
                            生成提示词
                            <Input.TextArea disabled={busy} rows={6} maxLength={16000} value={recipe.prompt} onChange={(e) => setRecipe({ ...recipe, prompt: e.target.value })} />
                        </label>
                        <p className="text-sm text-[var(--text-secondary)]">调整图片或参考板模式后，请核对提示词中的图号。确认导入会将所选图片上传至当前工作区，不会自动生成。仅用于授权范围内的创作，请勿转售或分发原图。</p>
                        {limit !== undefined && count > limit && <Alert type="warning" title={"当前模型最多支持 " + limit + " 张参考图，请切换模型或减少选图。"} />}
                        <div className="mt-auto flex flex-wrap justify-end gap-2">
                            {busy ? (
                                <Spin />
                            ) : canvas ? (
                                <>
                                    <Button onClick={() => run("images")}>仅插入图片</Button>
                                    {target && (
                                        <Button type="primary" onClick={() => run("connect")}>
                                            连接到当前节点（保留原提示词）
                                        </Button>
                                    )}
                                    <Button type={target ? "default" : "primary"} onClick={() => run("workflow")}>
                                        创建生成工作流
                                    </Button>
                                </>
                            ) : quick ? (
                                <Button type="primary" disabled={limit !== undefined && count > limit} onClick={() => run("quick")}>
                                    填入快捷创作
                                </Button>
                            ) : (
                                <>
                                    <Button onClick={() => run("assets")}>加入素材库</Button>
                                    {!workspaceTeamId && <Button onClick={() => transfer("/create")}>快捷创作</Button>}
                                    <Select className="min-w-48" placeholder="导入已有画布" showSearch optionFilterProp="label" options={projects.map((p) => ({ label: p.title, value: p.id }))} onChange={(id) => transfer("/canvas/" + id)} />
                                    <Button type="primary" onClick={() => run("new")}>
                                        新建画布并导入
                                    </Button>
                                </>
                            )}
                        </div>
                    </div>
                ) : section === "favorites" || section === "recent" ? (
                    <div className="flex-1 overflow-auto">
                        {!shelves[section].length && <p className="p-12 text-center">暂无搭配。选择参考图后可以收藏，导入后会记录最近使用。</p>}
                        {shelves[section].map((item, i) => (
                            <button className="flex w-full items-center gap-4 border-b border-[var(--border-default)] p-3 text-left" key={i} onClick={() => setRecipe(item)}>
                                <span className="w-32 shrink-0">
                                    <Thumbnail item={item.references[0]} />
                                </span>
                                <span className="line-clamp-3">
                                    {item.references.length} 张 · {item.prompt || referenceInfo(item.references[0]).title}
                                </span>
                            </button>
                        ))}
                    </div>
                ) : section !== "gallery" ? (
                    <>
                        <div className="grid flex-1 auto-rows-min grid-cols-2 gap-4 overflow-auto sm:grid-cols-4">
                            {Object.entries(collections[section].items).map(([id, label]) => {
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
                                        {label}
                                    </button>
                                );
                            })}
                        </div>
                        <div className="flex items-center justify-end gap-3">
                            FrameIsle · 已选 {chosen.length}/8
                            <Button
                                onClick={() => {
                                    setChosen([]);
                                    setBase(undefined);
                                }}
                            >
                                清空
                            </Button>
                            <Button type="primary" disabled={!chosen.length} onClick={() => setRecipe({ prompt: "", mode: "multi", ...base, references: chosen })}>
                                预览搭配
                            </Button>
                        </div>
                    </>
                ) : (
                    <a href={galleryBase} target="_blank" rel="noreferrer">
                        在新窗口打开 AI Girls Gallery ↗
                    </a>
                )}
            </div>
        </AppModal>
    );
}
