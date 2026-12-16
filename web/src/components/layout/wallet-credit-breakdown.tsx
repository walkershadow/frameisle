import { useTranslation } from "react-i18next";
import type { CreditBalance, WalletSummary } from "@/services/api/wallet";
import { groupedMicrocredits as amount, splitGrants } from "@/lib/credit-balance";

export function WalletCreditBreakdown({ balance, progress }: { balance: CreditBalance; progress?: WalletSummary["rewards"] }) {
    const { t } = useTranslation();
    const { gift, rewards } = splitGrants(balance);
    const spent = BigInt(progress?.spentMicrocredits || "0");
    const bonus = progress?.tiers.filter((t) => BigInt(t.threshold) * BigInt(1000000) <= spent).at(-1)?.bonus || 0;
    return (
        <section className="px-6 pb-4 text-sm" aria-label={t("creditBalance.title")}>
            <div className="flex flex-wrap gap-x-6 gap-y-1 tabular-nums">
                {(
                    [
                        [t("giftCredits.rewards"), rewards, t("giftCredits.allModelsScope")],
                        [t("giftCredits.gift"), gift, t("giftCredits.giftScope")],
                    ] as const
                ).map(([name, bucket, scope]) => (
                    <span key={name} className="inline-flex flex-wrap items-baseline gap-x-2">
                        <span>
                            <strong>
                                {name} {amount(String(bucket.available))}
                            </strong>{" "}
                            · {t("creditBalance.reserved")} {amount(String(bucket.reserved))}
                        </span>
                        <small className="text-xs text-foreground/65">{scope}</small>
                    </span>
                ))}
            </div>
            {progress && (
                <details className="mt-2 rounded-lg bg-muted/50 px-3 py-2">
                    <summary className="cursor-pointer">{t("giftCredits.monthStatus", { spent: amount(progress.spentMicrocredits), bonus: bonus.toLocaleString("en-US") })}</summary>
                    <div className="mt-2 flex flex-wrap gap-3">
                        {progress.tiers.map((tier) => (
                            <span key={tier.threshold} className={spent >= BigInt(tier.threshold) * BigInt(1000000) ? "font-semibold text-primary" : ""}>
                                {tier.threshold.toLocaleString("en-US")} {t("giftCredits.credits")} → {tier.bonus.toLocaleString("en-US")} {t("giftCredits.rewards")}
                            </span>
                        ))}
                    </div>
                    <p className="text-foreground/65">{t("giftCredits.monthRules")}</p>
                    <small>
                        {new Date(progress.startsAt).toISOString().slice(0, 10)} → {new Date(progress.endsAt).toISOString().slice(0, 10)} UTC
                    </small>
                </details>
            )}
            {balance.grants.length === 0 ? (
                <p>{t("creditBalance.empty")}</p>
            ) : (
                <details>
                    <summary>{t("creditBalance.details")}</summary>
                    <ul className="space-y-3 mt-2">
                        {balance.grants.map((grant) => (
                            <li key={grant.id} className="border border-border p-3">
                                <p>
                                    {t(
                                        grant.kind === "reward_topup"
                                            ? "giftCredits.topupReward"
                                            : grant.kind === "reward_monthly"
                                              ? "giftCredits.monthReward"
                                              : grant.kind === "redeem"
                                                ? "giftCredits.redeemGrant"
                                                : grant.kind === "manual"
                                                  ? "giftCredits.manualGrant"
                                                  : "giftCredits.dailyGrant",
                                    )}{" "}
                                    · {grant.business_day} ·{" "}
                                    {t(Date.parse(grant.expires_at) <= Date.parse(balance.as_of) ? "creditBalance.expired" : Date.parse(grant.starts_at) > Date.parse(balance.as_of) ? "creditBalance.pending" : "creditBalance.active")}
                                </p>
                                <p>
                                    {t("creditBalance.available")}: {amount(grant.available)} · {t("creditBalance.reserved")}: {amount(grant.reserved)} · {t("creditBalance.consumed")}: {amount(grant.consumed)} · {t("creditBalance.expired")}:{" "}
                                    {amount(grant.expired)}
                                </p>
                                <p>
                                    {t("creditBalance.scope")}: {grant.scope.capabilities.map((c) => t("giftCredits.scope." + c, { defaultValue: c })).join(", ") || "—"} / {grant.scope.modelIds.join(", ") || "—"}
                                </p>
                                <p>
                                    UTC: {new Date(grant.starts_at).toISOString()} – {grant.expires_at.startsWith("9999-") ? t("giftCredits.permanent") : new Date(grant.expires_at).toISOString()}
                                </p>
                            </li>
                        ))}
                    </ul>
                </details>
            )}
        </section>
    );
}
