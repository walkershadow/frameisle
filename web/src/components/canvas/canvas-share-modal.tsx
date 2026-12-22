import { HallPublish, hallLabel } from "@/components/hall-publish";
import { translate as translateStudio } from "@/i18n";
import { useCallback, useEffect, useMemo, useState } from "react";
import { App, Button, Input, Modal, Spin } from "antd";
import { Copy, Link2, RefreshCw, Share2, Unlink } from "lucide-react";

import { canvasThemes } from "@/lib/canvas-theme";
import { createCanvasShare, deleteCanvasShare, getCanvasShare, type CanvasShareStatus } from "@/services/api/canvas-share";
import { useActiveTheme } from "@/stores/canvas/use-canvas-theme-store";
import { Select } from "@/components/ui/base/select";

export function CanvasShareModal({ projectId, open, onClose, beforeCreate }: { projectId: string; open: boolean; onClose: () => void; beforeCreate: () => Promise<boolean | void> }) {
    const { message, modal } = App.useApp();
    const [publishing, setPublishing] = useState(false);
    const theme = canvasThemes[useActiveTheme()];
    const [share, setShare] = useState<CanvasShareStatus>({ enabled: false });
    const [expiresDays, setExpiresDays] = useState(0);
    const [loading, setLoading] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const shareUrl = useMemo(() => (share.token ? `${window.location.origin}/share/canvas/${share.token}` : ""), [share.token]);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const result = await getCanvasShare(projectId);
            setShare(result.share);
        } catch (error) {
            message.error(error instanceof Error ? error.message : translateStudio("studioCopy.sa3f7a60a282d"));
        } finally {
            setLoading(false);
        }
    }, [message, projectId]);

    useEffect(() => {
        if (open) void load();
    }, [load, open]);

    const copy = async (value = shareUrl) => {
        if (!value) return;
        await navigator.clipboard.writeText(value);
        message.success(translateStudio("studioCopy.s7c9e9d1aef5d"));
    };

    const create = async (rotate = false) => {
        setSubmitting(true);
        try {
            const saved = await beforeCreate();
            if (saved === false) return;
            const result = await createCanvasShare(projectId, { expiresDays, rotate });
            setShare(result.share);
            const url = result.share.token ? `${window.location.origin}/share/canvas/${result.share.token}` : "";
            await copy(url);
        } catch (error) {
            message.error(error instanceof Error ? error.message : translateStudio("studioCopy.s04a085ec3246"));
        } finally {
            setSubmitting(false);
        }
    };

    const revoke = () =>
        modal.confirm({
            title: translateStudio("studioCopy.s61e57378f848"),
            content: translateStudio("studioCopy.sb9f8348159ec"),
            okText: translateStudio("studioCopy.s4498d7263368"),
            okButtonProps: { danger: true },
            cancelText: translateStudio("studioCopy.s2cd0f3be8738"),
            onOk: async () => {
                await deleteCanvasShare(projectId);
                setShare({ enabled: false });
                message.success(translateStudio("studioCopy.s644c527673a3"));
            },
        });

    return (
        <Modal
            title={
                <span className="inline-flex items-center gap-2">
                    <Share2 className="size-4" />
                    {translateStudio("studioCopy.s855d4256037c")}
                </span>
            }
            open={open}
            onCancel={onClose}
            footer={null}
            centered
            width={520}
            destroyOnHidden
        >
            <Button className="mb-4" onClick={() => setPublishing(true)}>
                {hallLabel()}
            </Button>
            {publishing && <HallPublish source={{ source: "canvas", id: projectId }} onClose={() => setPublishing(false)} />}
            <Spin spinning={loading}>
                <div className="border-t pt-5" style={{ borderColor: theme.node.stroke }}>
                    <p className="mb-4 text-sm leading-6" style={{ color: theme.node.muted }}>
                        {translateStudio("studioCopy.sf2ac94b1d3f2")}
                    </p>
                    {share.enabled && shareUrl ? (
                        <div className="space-y-4">
                            <Input value={shareUrl} readOnly suffix={<Button type="text" className="!h-7 !w-7 !min-w-7 !p-0" icon={<Copy className="size-3.5" />} onClick={() => void copy()} aria-label={translateStudio("studioCopy.s5466b8035adc")} />} />
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <span className="text-xs" style={{ color: theme.node.muted }}>
                                    {share.expiresAt ? translateStudio("studioCopy.s16a8c2d74618", { p0: new Date(share.expiresAt).toLocaleString("zh-CN") }) : translateStudio("studioCopy.se056bf82a610")}
                                </span>
                                <div className="flex gap-2">
                                    <Button icon={<RefreshCw className="size-3.5" />} loading={submitting} onClick={() => void create(true)}>
                                        {translateStudio("studioCopy.s96dfc2897e42")}
                                    </Button>
                                    <Button danger icon={<Unlink className="size-3.5" />} onClick={revoke}>
                                        {translateStudio("studioCopy.s4498d7263368")}
                                    </Button>
                                </div>
                            </div>
                        </div>
                    ) : (
                        <div className="flex items-center gap-2">
                            <Select
                                value={expiresDays}
                                onChange={setExpiresDays}
                                className="min-w-40"
                                options={[
                                    { value: 0, label: translateStudio("studioCopy.s824fe235445d") },
                                    { value: 7, label: translateStudio("studioCopy.s66963305e88e") },
                                    { value: 30, label: translateStudio("studioCopy.se24984333d2b") },
                                ]}
                            />
                            <Button type="primary" icon={<Link2 className="size-4" />} loading={submitting} onClick={() => void create(false)}>
                                {translateStudio("studioCopy.sa71bf6df7576")}
                            </Button>
                        </div>
                    )}
                </div>
            </Spin>
        </Modal>
    );
}
