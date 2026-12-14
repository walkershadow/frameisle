import { useRef, useState } from "react";
import { App, Button, Form, Input, InputNumber, Table } from "antd";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Select } from "@/components/ui/base/select";
import { channelModelLabel } from "@/lib/channel-model-label";
import { createClientUUID } from "@/lib/client-id";
import { formatCredits } from "@/constant/credits";
import { listAdminAllChannelModels } from "@/services/api/wallet";
import { getUserRestrictedGrants, grantUserRestrictedCredits, type ManualGrantInput } from "@/services/api/restricted-grants";
import { ApiError } from "@/services/api/request";

type Values = { amount: number; modelIds: string[]; expiresAt: string; note?: string };
function defaultExpiry() {
    const date = new Date(Date.now() + 30 * 86400000);
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
export function AdminUserRestrictedGrants({ userId }: { userId: string }) {
    const { message } = App.useApp();
    const client = useQueryClient();
    const [form] = Form.useForm<Values>();
    const [saving, setSaving] = useState(false);
    const busy = useRef(false);
    const pending = useRef<{ fingerprint: string; input: ManualGrantInput } | undefined>(undefined);
    const catalog = useQuery({ queryKey: ["admin-grant-models", userId], queryFn: listAdminAllChannelModels });
    const grants = useQuery({ queryKey: ["admin-restricted-grants", userId], queryFn: () => getUserRestrictedGrants(userId) });
    const models = catalog.data?.models || [];
    const save = async (values: Values) => {
        if (busy.current) return;
        const amountMicrocredits = Math.round(values.amount * 1000000);
        const expiry = new Date(values.expiresAt);
        if (!Number.isSafeInteger(amountMicrocredits) || amountMicrocredits <= 0 || !Number.isFinite(expiry.getTime()) || expiry.getTime() <= Date.now()) {
            message.error("请填写有效的积分和未来到期时间");
            return;
        }
        const payload = { amountMicrocredits, modelIds: [...values.modelIds].sort(), expiresAt: expiry.toISOString(), note: values.note?.trim() || "" };
        const fingerprint = JSON.stringify(payload);
        if (pending.current && pending.current.fingerprint !== fingerprint) {
            message.error("上一笔赠送结果尚未确认，请先重试原参数或刷新列表核对；不要直接修改后再次赠送。");
            return;
        }
        pending.current ||= { fingerprint, input: { ...payload, id: createClientUUID() } };
        busy.current = true;
        setSaving(true);
        try {
            const { grant } = await grantUserRestrictedCredits(userId, pending.current.input);
            pending.current = undefined;
            message.success(`已赠送 ${formatCredits(grant.grantedMicrocredits)} 受限积分`);
            form.resetFields();
            void client.invalidateQueries({ queryKey: ["admin-restricted-grants", userId] });
            void client.invalidateQueries({ queryKey: ["wallet-balance", userId] });
        } catch (error) {
            if (error instanceof ApiError && [400, 401, 403, 404, 422].includes(error.status || 0)) pending.current = undefined;
            message.error(error instanceof Error ? error.message : "赠送未确认，请用原参数重试并核对记录");
        } finally {
            busy.current = false;
            setSaving(false);
        }
    };
    return (
        <section>
            <p>为当前用户单独赠送指定模型可用的积分。与普通余额、每日赠送分开记录，可多次赠送，优先消耗较早到期的适用额度。赠送不会改变用户的模型访问权限。</p>
            <Form form={form} layout="vertical" initialValues={{ amount: 50, expiresAt: defaultExpiry(), modelIds: [], note: "" }} onFinish={save} disabled={saving || Boolean(pending.current)}>
                <Form.Item name="amount" label="赠送积分" rules={[{ required: true }]}>
                    <InputNumber min={0.000001} max={100000} precision={6} />
                </Form.Item>
                <Form.Item name="modelIds" label="可用模型" rules={[{ required: true, type: "array", min: 1 }]} extra="按具体模型 ID 限定，可多选；同名模型的不同线路需分别选择。">
                    <Select
                        mode="multiple"
                        showSearch
                        optionFilterProp="label"
                        loading={catalog.isPending}
                        options={models.filter((item) => item.enabled && item.channelEnabled).map((item) => ({ value: item.id, label: `${channelModelLabel(item)} · ${item.channelName} (${item.id})` }))}
                    />
                </Form.Item>
                <Form.Item name="expiresAt" label="到期时间（当前设备时区）" rules={[{ required: true }]}>
                    <Input type="datetime-local" />
                </Form.Item>
                <Form.Item name="note" label="备注">
                    <Input.TextArea maxLength={300} showCount />
                </Form.Item>
                {catalog.isError && (
                    <p role="alert">
                        模型目录读取失败，无法赠送。<Button onClick={() => void catalog.refetch()}>重试</Button>
                    </p>
                )}
                <Button type="primary" htmlType="submit" loading={saving} disabled={!catalog.data || catalog.isError || Boolean(pending.current)}>
                    赠送受限积分
                </Button>
            </Form>
            {pending.current && !saving && (
                <p role="alert">
                    上一笔结果尚未确认，已保留请求 ID。
                    <Button
                        onClick={() => {
                            const input = pending.current?.input;
                            if (input) void save({ amount: input.amountMicrocredits / 1000000, modelIds: input.modelIds, expiresAt: input.expiresAt, note: input.note });
                        }}
                    >
                        用原请求重试并核对
                    </Button>
                </p>
            )}
            <div className="my-3">
                <strong>最近 200 笔定向赠送</strong>
                <Button className="ml-3" onClick={() => void grants.refetch()} loading={grants.isFetching}>
                    刷新记录
                </Button>
            </div>
            {grants.isError ? (
                <p role="alert">赠送记录读取失败，请刷新重试。</p>
            ) : (
                <Table
                    rowKey="id"
                    size="small"
                    loading={grants.isPending}
                    dataSource={grants.data?.grants || []}
                    pagination={{ pageSize: 10 }}
                    scroll={{ x: 1000 }}
                    columns={[
                        { title: "赠送时间", dataIndex: "createdAt", render: (v: string) => new Date(v).toLocaleString() },
                        { title: "赠送", dataIndex: "grantedMicrocredits", render: (v: number) => formatCredits(v) },
                        { title: "可用", dataIndex: "availableMicrocredits", render: (v: number) => formatCredits(v) },
                        { title: "冻结", dataIndex: "reservedMicrocredits", render: (v: number) => formatCredits(v) },
                        { title: "已使用", dataIndex: "consumedMicrocredits", render: (v: number) => formatCredits(v) },
                        { title: "已过期", dataIndex: "expiredMicrocredits", render: (v: number) => formatCredits(v) },
                        {
                            title: "可用模型",
                            dataIndex: "scope",
                            render: (scope: { modelIds: string[] }) =>
                                scope.modelIds
                                    .map((id) => {
                                        const item = models.find((model) => model.id === id);
                                        return item ? channelModelLabel(item) : id;
                                    })
                                    .join("、"),
                        },
                        { title: "到期时间", dataIndex: "periodEnd", render: (v: string) => new Date(v).toLocaleString() },
                        { title: "备注", dataIndex: "note" },
                    ]}
                />
            )}
        </section>
    );
}
