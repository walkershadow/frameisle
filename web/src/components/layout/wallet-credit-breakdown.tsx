import { useTranslation } from "react-i18next";
import type { CreditBalance } from "@/services/api/wallet";
import { formatMicrocreditsExact as amount } from "@/lib/credit-balance";

export function WalletCreditBreakdown({ balance }: { balance: CreditBalance }) {
    const { t } = useTranslation();
    return (
        <section className="px-6 pb-4 text-sm" aria-label={t("creditBalance.title")}>
            <p>
                {t("creditBalance.restricted")}: {amount(balance.restricted.available)} · {t("creditBalance.reserved")}: {amount(balance.restricted.reserved)}
            </p>
            <p className="text-foreground/60">{t("creditBalance.hint")}</p>
            {BigInt(balance.restricted.available) > BigInt(0) ? <p className="text-primary">{t("giftCredits.availableHint")}</p> : null}
            {balance.grants.length === 0 ? (
                <p>{t("creditBalance.empty")}</p>
            ) : (
                <details>
                    <summary>{t("creditBalance.details")}</summary>
                    <ul className="space-y-3 mt-2">
                        {balance.grants.map((grant) => (
                            <li key={grant.id} className="border border-border p-3">
                                <p>
                                    {t(grant.kind === "redeem" ? "giftCredits.redeemGrant" : grant.kind === "manual" ? "giftCredits.manualGrant" : "giftCredits.dailyGrant")} · {grant.business_day} ·{" "}
                                    {t(Date.parse(grant.expires_at) <= Date.parse(balance.as_of) ? "creditBalance.expired" : Date.parse(grant.starts_at) > Date.parse(balance.as_of) ? "creditBalance.pending" : "creditBalance.active")}
                                </p>
                                <p>
                                    {t("creditBalance.available")}: {amount(grant.available)} · {t("creditBalance.reserved")}: {amount(grant.reserved)} · {t("creditBalance.consumed")}: {amount(grant.consumed)} · {t("creditBalance.expired")}:{" "}
                                    {amount(grant.expired)}
                                </p>
                                <p>
                                    {t("creditBalance.scope")}: {grant.scope.capabilities.join(", ") || "—"} / {grant.scope.modelIds.join(", ") || "—"}
                                </p>
                                <p>
                                    UTC: {new Date(grant.starts_at).toISOString()} – {new Date(grant.expires_at).toISOString()}
                                </p>
                            </li>
                        ))}
                    </ul>
                </details>
            )}
        </section>
    );
}
