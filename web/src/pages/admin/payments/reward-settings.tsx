import { App, Button, Form, InputNumber, Switch } from "antd";
import { useState, useEffect } from "react";
import { getRewardPolicy, updateRewardPolicy, type RewardPolicy } from "@/services/api/payments";

export function RewardSettings() {
    const [form] = Form.useForm<RewardPolicy>();
    const { message } = App.useApp();
    const [policy, setPolicy] = useState<RewardPolicy>();
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const [reload, setReload] = useState(0);
    useEffect(() => {
        let active = true;
        getRewardPolicy()
            .then((p) => {
                if (active) {
                    setPolicy(p);
                    form.setFieldsValue(p);
                    setError("");
                }
            })
            .catch((e) => {
                if (active) setError(e.message || "加载失败");
            });
        return () => {
            active = false;
        };
    }, [form, reload]);
    async function save(values: RewardPolicy) {
        if (!policy || saving) return;
        setSaving(true);
        try {
            const next = await updateRewardPolicy({ ...policy, ...values });
            setPolicy(next);
            form.setFieldsValue(next);
            message.success("月度返赠已保存");
        } catch (e) {
            message.error(e instanceof Error ? e.message : "保存失败");
        } finally {
            setSaving(false);
        }
    }
    if (!policy)
        return (
            <div>
                {error || "正在加载…"}
                {error && <Button onClick={() => setReload((x) => x + 1)}>重试</Button>}
            </div>
        );
    return (
        <Form form={form} layout="vertical" className="max-w-2xl" onFinish={save} disabled={saving}>
            <h3 className="text-base font-semibold">月度消费返赠</h3>
            <p className="my-3 text-sm text-foreground/70">按 UTC 自然月统计个人模型结算，优先计入首次启用后在线充值的本金。历史余额、Gift、Rewards 和团队消费不计入。达到多档只返最高档，次月发放，当月有效。</p>
            <p className="mb-3 text-sm">首次启用立即生效。活动期间调整或关闭于下月 1 日生效。充值赠送请在「充值商品」中设置。</p>
            <Form.Item name="enabled" valuePropName="checked" label="启用月度返赠">
                <Switch />
            </Form.Item>
            {policy.version > 0 && (
                <p className="mb-4 text-sm">
                    已保存版本 v{policy.version} · 生效时间 {new Date(policy.effectiveFrom).toUTCString()}
                </p>
            )}
            <Form.List name="tiers">
                {(fields, { add, remove }) => (
                    <>
                        {fields.map(({ key, name }) => (
                            <div key={key} className="flex flex-wrap items-center gap-3">
                                <Form.Item label="月消费达到（Credits）" name={[name, "threshold"]} rules={[{ required: true }]}>
                                    <InputNumber min={1} max={1000000000} precision={0} className="w-full" />
                                </Form.Item>
                                <Form.Item label="次月返赠（Rewards）" name={[name, "bonus"]} rules={[{ required: true }]}>
                                    <InputNumber min={1} max={1000000000} precision={0} className="w-full" />
                                </Form.Item>
                                <Button disabled={fields.length === 1 || saving} onClick={() => remove(name)}>
                                    移除
                                </Button>
                            </div>
                        ))}
                        <Button disabled={fields.length >= 20 || saving} onClick={() => add({})}>
                            添加档位
                        </Button>
                    </>
                )}
            </Form.List>
            <p className="my-4 text-sm text-foreground/65">按积分递增填写。以 $1 = 100 Credits 为例，300,000 积分对应 $3,000。</p>
            <Button type="primary" htmlType="submit" loading={saving}>
                保存规则
            </Button>
        </Form>
    );
}
