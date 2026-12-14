import { useQuery } from "@tanstack/react-query";
import { Button, Table } from "antd";
import { getUserCreationEvents } from "@/services/api/creation-events";

const eventLabels: Record<string, string> = { gift_shown: "展示赠送提示", trial_selected: "选择视频示例", model_selected: "手动选择模型", generate_clicked: "点击生成", submit_accepted: "后端已受理", submit_failed: "提交未成功" };
const reasonLabels: Record<string, string> = {
    rate_limited: "请求过于频繁",
    model_unavailable: "模型或报价不可用",
    permission_denied: "登录或权限失效",
    busy: "已有提交处理中",
    not_ready: "输入或素材未就绪",
    no_model: "未选择模型",
    invalid_settings: "参数不支持",
    references_adjusting: "素材数量待调整",
    runtime_load: "页面运行模块加载失败",
    skill_context: "技能准备失败",
    insufficient_credits: "积分或额度不足",
    request_failed: "请求失败",
    cancelled: "提交已取消",
    network: "网络异常",
};
export function AdminUserCreationEvents({ userId }: { userId: string }) {
    const query = useQuery({ queryKey: ["admin-creation-events", userId], queryFn: () => getUserCreationEvents(userId) });
    return (
        <section>
            <p>最近 200 条，保留 90 天。浏览器上报可能缺失；“后端已受理”不代表生成完成，最终结果请结合生成任务核对。尝试 ID 用于串联同一次提交。</p>
            <Button onClick={() => void query.refetch()} loading={query.isFetching}>
                刷新
            </Button>
            {query.isError ? (
                <p role="alert">行为记录读取失败，请重试。</p>
            ) : (
                <Table
                    rowKey="id"
                    size="small"
                    loading={query.isPending}
                    dataSource={query.data?.events || []}
                    pagination={{ pageSize: 20 }}
                    scroll={{ x: 1000 }}
                    columns={[
                        { title: "时间", dataIndex: "createdAt", render: (value: string) => new Date(value).toLocaleString() },
                        { title: "行为", dataIndex: "event", render: (value: string) => eventLabels[value] || value },
                        { title: "类型", dataIndex: "capability" },
                        { title: "模型 ID", dataIndex: "modelId" },
                        { title: "原因", dataIndex: "reason", render: (value: string) => reasonLabels[value] || "—" },
                        { title: "尝试 ID", dataIndex: "attemptId", ellipsis: true },
                        { title: "任务 ID", dataIndex: "taskId", ellipsis: true },
                    ]}
                />
            )}
        </section>
    );
}
