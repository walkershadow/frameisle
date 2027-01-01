import type { AdminUserDetail } from "@/services/api/auth";
import { loginMethodLabels } from "../login-logs/login-log-display";

function visitLabel(source: string, medium: string) {
    if (!source) return "未记录";
    if (source === "direct" && medium === "none") return "直接访问";
    return [source, medium].filter(Boolean).join(" / ");
}

export function userAcquisitionItems(data: AdminUserDetail["acquisition"]) {
    const link = data.linkName || data.linkCode;
    const channel = data.signupSource && data.signupMedium !== "none" ? data.signupSource : "";
    const promotion = [channel, link, data.campaign && `活动：${data.campaign}`].filter(Boolean).join(" · ");
    const inviter = data.inviterUsername ? [data.inviterDisplayName, `@${data.inviterUsername}`].filter(Boolean).join(" ") : data.inviterId;
    return [
        { key: "registrationMethod", label: "注册方式", children: data.registrationMethod === "google" ? "Google" : loginMethodLabels[data.registrationMethod] || "未记录" },
        { key: "inviter", label: "邀请人", children: inviter || "无邀请记录" },
        { key: "firstSource", label: "首次访问来源", children: visitLabel(data.firstSource, data.firstMedium) },
        { key: "signupSource", label: "注册前最后来源", children: visitLabel(data.signupSource, data.signupMedium) },
        { key: "promotion", label: "推广渠道及活动", span: "filled" as const, children: promotion || "未记录" },
    ];
}
