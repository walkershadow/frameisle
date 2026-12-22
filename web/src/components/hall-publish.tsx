import { recipeText } from "@/lib/inspirations/recipe";
import { useState, useEffect } from "react";
import { App, Button, Checkbox, Input, Alert, Spin, Radio } from "antd";
import { currentLocale } from "@/i18n";
import { AppModal } from "@/components/ui/product/app-modal";
import { useUserStore } from "@/stores/use-user-store";
import { getActiveUserScope } from "@/lib/user-scope";
import { resourceFileUrl } from "@/services/api/resources";
import { adminResourceFileUrl } from "@/services/api/admin-storage";
import { previewHall, submitHall, type HallInput, type HallPreview, type HallSource, type HallSnapshot } from "@/services/api/hall";
import { ensureAssetAvailableForRecommendation, prepareCanvasForCloudAction } from "@/services/user-data-sync";

export const hallLabel = () => (currentLocale() === "zh-CN" ? "发布到灵感大厅" : "Publish to Inspiration Hall");
export function HallSummary({ item, admin = false, select }: { item: HallSnapshot; admin?: boolean; select?: (i: number) => void }) {
    const zh = currentLocale() === "zh-CN";
    return (
        <div className="grid gap-2">
            <div>
                {item.author || (zh ? "匿名" : "Anonymous")} · {item.tags} {item.description}
            </div>
            {item.parameters && <div className="break-words text-sm">{recipeText(item.parameters)}</div>}
            {item.prompt && <p className="whitespace-pre-wrap break-words">{item.prompt}</p>}
            <div className="flex flex-wrap gap-3">
                {item.representations?.map((m, i) => {
                    const src = admin ? adminResourceFileUrl(m.resourceId) : resourceFileUrl(m.resourceId);
                    return (
                        <div key={i} className="grid gap-1">
                            {m.kind === "video" ? <video className="h-28 w-36" controls src={src} preload="metadata" /> : m.kind === "audio" ? <audio controls src={src} /> : <img className="h-28 w-36 object-contain" alt={String(i + 1)} src={src} />}
                            {select ? (
                                <Radio checked={i === item.cover} onChange={() => select(i)}>
                                    {zh ? "封面" : "Cover"} {i + 1}
                                </Radio>
                            ) : (
                                <small>
                                    #{i + 1} {i === item.cover ? (zh ? "封面" : "Cover") : item.roles?.[i - 1] ? (zh ? { "first-frame": "首帧", "last-frame": "尾帧", reference: "参考素材" }[item.roles[i - 1]] : item.roles[i - 1]) : ""}
                                </small>
                            )}
                        </div>
                    );
                })}
            </div>
            {item.nodes && (
                <details open>
                    <summary>
                        {item.nodes.length} {zh ? "个节点" : "nodes"} · {item.connections?.length || 0} {zh ? "条连线" : "links"}
                    </summary>
                    {item.nodes.map((n) => (
                        <div key={n.id} className="my-2 rounded-lg bg-muted p-2 text-sm">
                            <b>
                                {n.id} · {n.title || n.type} {n.slot >= 0 ? "#" + (n.slot + 1) : ""}
                            </b>
                            <div>{recipeText(n.metadata as import("@/services/api/hall").HallParameters)}</div>
                            {[...new Set([n.metadata?.prompt, n.metadata?.composerContent, n.metadata?.content].filter(Boolean))].map((v, i) => (
                                <p key={i} className="whitespace-pre-wrap break-words">
                                    {String(v)}
                                </p>
                            ))}
                        </div>
                    ))}
                    <small>{item.connections?.map((e) => e.fromNodeId + " → " + e.toNodeId).join(" · ")}</small>
                </details>
            )}
        </div>
    );
}
export function HallPublish({ source, onClose }: { source: HallSource; onClose: () => void }) {
    const zh = currentLocale() === "zh-CN";
    const admin = useUserStore((s) => s.user?.role === "admin");
    const { message } = App.useApp();
    const [scope] = useState(getActiveUserScope);
    const [form, setForm] = useState<HallInput>({ ...source, anonymous: true });
    const [preview, setPreview] = useState<HallPreview>();
    const [error, setError] = useState("");
    const [consent, setConsent] = useState(false);
    const [busy, setBusy] = useState(false);
    const [step, setStep] = useState(0);
    function change(patch: Partial<HallInput>) {
        setForm((old) => ({ ...old, ...patch }));
        setStep(0);
        setConsent(false);
    }
    useEffect(() => {
        let alive = true;
        async function load() {
            setBusy(true);
            try {
                if (source.source === "canvas") await prepareCanvasForCloudAction(source.id);
                else if (source.source === "asset") await ensureAssetAvailableForRecommendation(source.id);
                const result = await previewHall(form);
                if (alive) {
                    setPreview(result);
                    setForm({ ...form, title: result.title, prompt: result.prompt, ...result.previous, parameters: result.previous?.parameters ?? result.parameters });
                }
            } catch (e) {
                if (alive) setError(String(e));
            } finally {
                if (alive) setBusy(false);
            }
        }
        void load();
        return () => {
            alive = false;
        };
    }, []);
    const pending = preview?.status === "pending";
    async function next() {
        if (busy || scope !== getActiveUserScope()) return;
        setBusy(true);
        setError("");
        try {
            if (source.source === "canvas") await prepareCanvasForCloudAction(source.id);
            if (step === 0) {
                const data = await previewHall(form);
                setPreview(data);
                setStep(1);
                setConsent(false);
            } else if (preview && consent) {
                const result = await submitHall(form, preview.digest);
                message.success(result.status === "approved" ? (zh ? "已发布到灵感大厅" : "Published") : zh ? "已提交审核" : "Submitted for review");
                window.dispatchEvent(new Event("hall-updated"));
                onClose();
            }
        } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
            setStep(0);
            setConsent(false);
        } finally {
            setBusy(false);
        }
    }
    const statuses: Record<string, string> = zh
        ? { pending: "等待管理员审核", approved: "已发布过，提交新版本将更新原条目", changes_requested: "退回补充", rejected: "已拒绝" }
        : { pending: "Pending review", approved: "Previously published. Submit to update.", changes_requested: "Changes requested", rejected: "Rejected" };
    return (
        <AppModal open flush width={720} footer={null} onCancel={onClose} closable={!busy} mask={{ closable: !busy }}>
            <div className="grid max-h-[82dvh] gap-4 overflow-auto p-6" data-canvas-no-zoom data-canvas-wheel-scroll>
                <strong className="text-lg">{hallLabel()}</strong>
                {error && <Alert type="error" title={error} />}
                {preview?.status && <Alert type="info" title={[statuses[preview.status], preview.note].filter(Boolean).join(" · ")} />}
                {busy && !preview && <Spin />}
                {!pending && (
                    <>
                        {step === 0 ? (
                            <div className="grid gap-3">
                                <label>
                                    {zh ? "标题" : "Title"}
                                    <Input maxLength={160} value={form.title} onChange={(e) => change({ title: e.target.value })} />
                                </label>
                                <label>
                                    {zh ? "简介" : "Description"}
                                    <Input.TextArea rows={2} maxLength={1000} value={form.description} onChange={(e) => change({ description: e.target.value })} />
                                </label>
                                <label>
                                    {zh ? "标签（逗号分隔）" : "Tags (comma separated)"}
                                    <Input maxLength={240} value={form.tags} onChange={(e) => change({ tags: e.target.value })} />
                                </label>
                                <label>
                                    {source.source === "canvas" ? (zh ? "使用说明（可选）" : "Instructions (optional)") : zh ? "提示词" : "Prompt"}
                                    <Input.TextArea rows={4} maxLength={16000} value={form.prompt} onChange={(e) => change({ prompt: e.target.value })} />
                                </label>
                                {(preview?.kind === "image" || preview?.kind === "video") && (
                                    <>
                                        <Checkbox checked={!form.hideParameters} onChange={(e) => change({ hideParameters: !e.target.checked })}>
                                            {zh ? "公开生成参数" : "Share generation settings"}
                                        </Checkbox>
                                        {!form.hideParameters && (
                                            <div className="grid gap-2">
                                                <small>{recipeText(form.parameters) || (zh ? "未找到完整记录，可手动补充" : "Incomplete history. Add settings below.")}</small>
                                                <div className="grid grid-cols-2 gap-2">
                                                    {(["modelKey", "size", ...(preview.kind === "video" ? ["vquality", "seconds"] : ["imageResolution", "quality"])] as const).map((key) => {
                                                        const k = key as keyof NonNullable<HallInput["parameters"]>;
                                                        const label = (
                                                            {
                                                                modelKey: zh ? "模型标识" : "Model",
                                                                size: zh ? "比例" : "Ratio",
                                                                imageResolution: zh ? "图片分辨率" : "Image resolution",
                                                                quality: zh ? "画质" : "Quality",
                                                                vquality: zh ? "视频分辨率" : "Resolution",
                                                                seconds: zh ? "秒数" : "Seconds",
                                                            } as Record<string, string>
                                                        )[k];
                                                        return (
                                                            <label key={k}>
                                                                {label}
                                                                <Input
                                                                    maxLength={120}
                                                                    type={k === "seconds" ? "number" : "text"}
                                                                    value={String(form.parameters?.[k] ?? "")}
                                                                    onChange={(e) => change({ parameters: { ...form.parameters, [k]: k === "seconds" ? Number(e.target.value) : e.target.value, ...(k === "modelKey" ? { logicalModelId: "" } : {}) } })}
                                                                />
                                                            </label>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        )}
                                        {Boolean(preview.referenceCount) && (
                                            <Checkbox checked={!!form.shareReferences} onChange={(e) => change({ shareReferences: e.target.checked })}>
                                                {zh ? "同时公开参考素材" : "Include reference media"} ({preview.referenceCount})
                                            </Checkbox>
                                        )}
                                    </>
                                )}
                                <Checkbox checked={form.anonymous} onChange={(e) => change({ anonymous: e.target.checked })}>
                                    {zh ? "匿名发布" : "Publish anonymously"}
                                </Checkbox>
                                {source.source === "canvas" && (
                                    <Checkbox checked={form.omitMedia} onChange={(e) => change({ omitMedia: e.target.checked, cover: 0 })}>
                                        {zh ? "只公开结构、文本和提示词，不含媒体" : "Exclude media and share structure, text and prompts only"}
                                    </Checkbox>
                                )}
                                {!form.omitMedia && preview?.representations?.length ? (
                                    <HallSummary item={{ ...preview, parameters: undefined, cover: form.cover || 0, nodes: undefined, prompt: "" }} select={source.source === "canvas" ? (cover) => change({ cover }) : undefined} />
                                ) : null}
                            </div>
                        ) : (
                            preview && (
                                <>
                                    <b>{preview.title}</b>
                                    <HallSummary item={preview} />
                                    <Alert type="warning" title={zh ? "以上内容将公开。请检查所有提示词和媒体，移除隐私、密钥和无权分享的内容。" : "Check all prompts and media for private, sensitive or unauthorized content before publishing."} />
                                    <Checkbox checked={consent} onChange={(e) => setConsent(e.target.checked)}>
                                        {zh ? "我确认拥有发布权限，并授权 FrameIsle 和用户复用以上内容，包括商业用途。" : "I have permission to publish and authorize reuse by FrameIsle and its users, including commercial use."}
                                    </Checkbox>
                                </>
                            )
                        )}
                        <div className="flex justify-end gap-2">
                            {step === 1 && (
                                <Button disabled={busy} onClick={() => change({})}>
                                    {zh ? "返回修改" : "Edit"}
                                </Button>
                            )}
                            <Button type="primary" loading={busy} disabled={step === 1 && !consent} onClick={next}>
                                {step === 0 ? (zh ? "预览公开内容" : "Preview publication") : admin ? (zh ? "直接发布" : "Publish now") : zh ? "提交审核" : "Submit for review"}
                            </Button>
                        </div>
                    </>
                )}
            </div>
        </AppModal>
    );
}
