import { expect, test } from "bun:test";
import { userAcquisitionItems } from "../src/pages/admin/users/user-acquisition";
import type { AdminUserDetail } from "../src/services/api/auth";

const empty: AdminUserDetail["acquisition"] = {
    firstSource: "",
    firstMedium: "",
    signupSource: "",
    signupMedium: "",
    linkName: "",
    linkCode: "",
    campaign: "",
    registrationMethod: "",
    inviterId: "",
    inviterUsername: "",
    inviterDisplayName: "",
};

function values(fields: Partial<typeof empty>) {
    return Object.fromEntries(userAcquisitionItems({ ...empty, ...fields }).map(({ label, children }) => [label, children]));
}

test("账号概览区分缺失记录与直接访问", () => {
    expect(values({})).toEqual({ 注册方式: "未记录", 邀请人: "无邀请记录", 首次访问来源: "未记录", 注册前最后来源: "未记录", 推广渠道及活动: "未记录" });
    expect(values({ signupSource: "direct", signupMedium: "none" }).注册前最后来源).toBe("直接访问");
});

test("注册方式与来源独立，推广信息使用注册前最后渠道", () => {
    expect(
        values({
            registrationMethod: "google",
            firstSource: "bing",
            firstMedium: "organic",
            signupSource: "reddit",
            signupMedium: "social",
            linkName: "社区推广",
            campaign: "launch",
            inviterUsername: "alice",
            inviterDisplayName: "Alice",
        }),
    ).toEqual({ 注册方式: "Google", 邀请人: "Alice @alice", 首次访问来源: "bing / organic", 注册前最后来源: "reddit / social", 推广渠道及活动: "reddit · 社区推广 · 活动：launch" });
    expect(values({ linkCode: "old-link", inviterId: "inviter", registrationMethod: "password" })).toMatchObject({ 推广渠道及活动: "old-link", 邀请人: "inviter", 注册方式: "密码" });
});
