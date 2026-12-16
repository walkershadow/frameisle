import { expect, test } from "bun:test";
import "@/i18n";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { groupedMicrocredits, formatMicrocreditsExact } from "@/lib/credit-balance";
import { WalletCreditBreakdown } from "@/components/layout/wallet-credit-breakdown";
import type { CreditBalance } from "@/services/api/wallet";

test("amount display preserves int64 precision and negative ordinary balances", () => {
    expect(formatMicrocreditsExact("9007199254740993")).toBe("9007199254.740993");
    expect(groupedMicrocredits("9007199254740993")).toBe("9,007,199,254.740993");
    expect(formatMicrocreditsExact("-1")).toBe("-0.000001");
    expect(formatMicrocreditsExact("0")).toBe("0");
});
test("real grant component shows scope, UTC expiry and original frozen funds", () => {
    const balance: CreditBalance = {
        unit: "microcredits",
        microcredits_per_point: "1000000",
        timezone: "UTC",
        as_of: "2026-11-28T00:00:00Z",
        ordinary: { available: "1000000", reserved: "0" },
        restricted: { available: "0", reserved: "500000" },
        grants: [
            {
                id: "g",
                kind: "daily",
                business_day: "2026-11-27",
                starts_at: "2026-11-27T00:00:00Z",
                expires_at: "2026-11-28T08:00:00+08:00",
                scope: { capabilities: ["video"], modelIds: ["cm-video"] },
                available: "0",
                reserved: "500000",
                consumed: "1",
                expired: "499999",
            },
        ],
    };
    const mixed = { ...balance, grants: ["manual", "reward_topup", "reward_monthly"].map((kind, i) => ({ ...balance.grants[0], id: String(i), kind, available: String((i + 1) * 1000000) })) };
    const split = renderToStaticMarkup(
        <WalletCreditBreakdown
            balance={mixed}
            progress={{
                spentMicrocredits: "300000000000",
                tiers: [
                    { threshold: 300000, bonus: 30000 },
                    { threshold: 500000, bonus: 50000 },
                ],
                startsAt: "2026-11-01",
                endsAt: "2026-12-01",
            }}
        />,
    );
    for (const text of ["赠送积分 1", "奖励积分 5", "适用于所有模型", "适用于指定模型", "充值赠送", "月度返赠", "预计次月返 30,000"]) expect(split).toContain(text);
    const html = renderToStaticMarkup(<WalletCreditBreakdown balance={balance} />);
    for (const expected of ["已过期", "0.5", "0.000001", "0.499999", "cm-video", "2026-11-28T00:00:00.000Z"]) expect(html).toContain(expected);
    expect(renderToStaticMarkup(<WalletCreditBreakdown balance={{ ...balance, grants: [] }} />)).toContain("暂无受限额度");
});
test("admin restricted policy real form: disabled drafts, error and retry", () => {
    const result = Bun.spawnSync([process.execPath, "test", "./test/fixtures/daily-grant-policy.harness.tsx", "--timeout", "30000"], { cwd: resolve(import.meta.dir, ".."), timeout: 180000 });
    const output = new TextDecoder().decode(result.stdout) + new TextDecoder().decode(result.stderr);
    expect(result.exitCode, output).toBe(0);
    expect(output).toContain("0 fail");
}, 185000);
