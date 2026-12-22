import { App, Button, Input, InputNumber, Table, Tag, Switch } from "antd";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { fetchHall, editHall, type HallCard } from "@/services/api/hall";
import { AppModal } from "@/components/ui/product/app-modal";
import { canvasTemplateCards } from "@/lib/inspirations/canvas-templates";

export function HallManagement() {
    const { message } = App.useApp();
    const [editing, setEditing] = useState<HallCard>();
    const [busy, setBusy] = useState(false);
    const query = useQuery({ queryKey: ["admin-hall"], queryFn: ({ signal }) => fetchHall(true, signal) });
    async function save(item: HallCard) {
        setBusy(true);
        try {
            await editHall(item);
            setEditing(undefined);
            await query.refetch();
            window.dispatchEvent(new Event("hall-updated"));
            message.success(item.visible ? "灵感大厅已更新" : "已下架");
        } catch (e) {
            message.error(e instanceof Error ? e.message : "更新失败");
        } finally {
            setBusy(false);
        }
    }
    return (
        <>
            {query.isError && <p role="alert">读取灵感失败，请刷新重试</p>}
            <Table
                rowKey="id"
                loading={query.isFetching}
                dataSource={query.data || []}
                pagination={{ pageSize: 20 }}
                columns={[
                    {
                        title: "标题",
                        render: (_, row) => (
                            <div className="flex items-center gap-3">
                                {row.builtin && <img className="h-14 w-12 rounded object-cover" src={canvasTemplateCards.find((c) => c.canvasTemplateId === row.id)?.image} alt="" />}
                                <strong>{row.title}</strong>
                            </div>
                        ),
                    },
                    { title: "来源", render: (_, row) => (row.builtin ? "内置模板" : row.author || "匿名投稿") },
                    { title: "类型", render: (_, row) => <Tag>{{ canvas: "画布", image: "图片", video: "视频", text: "文本" }[row.kind]}</Tag> },
                    { title: "排序", dataIndex: "rank" },
                    { title: "公开状态", render: (_, row) => <Switch checkedChildren="已上架" unCheckedChildren="已下架" disabled={busy} checked={row.visible} onChange={(visible) => void save({ ...row, visible })} /> },
                    { title: "操作", render: (_, row) => <Button onClick={() => setEditing(row)}>编辑</Button> },
                ]}
            />
            {editing && (
                <AppModal open flush footer={null} onCancel={() => setEditing(undefined)}>
                    <div className="grid gap-4 p-6">
                        <b>编辑灵感</b>
                        <label>
                            标题
                            <Input maxLength={160} value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} />
                        </label>
                        <label>
                            简介
                            <Input.TextArea
                                rows={3}
                                maxLength={1000}
                                placeholder={canvasTemplateCards.find((c) => c.canvasTemplateId === editing.id)?.description}
                                value={editing.description}
                                onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                            />
                        </label>
                        <label>
                            标签（逗号分隔）
                            <Input maxLength={240} value={editing.tags} onChange={(e) => setEditing({ ...editing, tags: e.target.value })} />
                        </label>
                        <label>
                            推荐排序（数字越大越靠前，0 跟随默认排序） <InputNumber min={0} max={9999} precision={0} value={editing.rank} onChange={(rank) => setEditing({ ...editing, rank: rank || 0 })} />
                        </label>
                        <Button type="primary" disabled={!editing.title.trim()} loading={busy} onClick={() => void save(editing)}>
                            保存
                        </Button>
                    </div>
                </AppModal>
            )}
        </>
    );
}
