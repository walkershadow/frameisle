import { expect, test } from "bun:test";
import { formatStorageDuration } from "@/lib/account-storage-usage";
import { paymentOrderGrantLabel } from "@/lib/payment-order-grant";
import { useLocaleStore } from "@/stores/use-locale-store";

test("storage plans and order summaries follow the active locale without changing billing periods", () => {
    const { locale } = useLocaleStore.getState();
    try {
        useLocaleStore.setState({ locale: "en-US" });
        expect([30, 90, 365, 730, 1, 31, 0].map(formatStorageDuration)).toEqual(["1 month", "3 months", "1 year", "2 years", "1 day", "31 days", "Permanent"]);
        expect(paymentOrderGrantLabel({ productKind: "storage", storageBytes: 50 * 1024 ** 3, storageDurationDays: 90, creditsMicrocredits: 0 })).toBe("50 GB Storage · 3 months");
        expect(paymentOrderGrantLabel({ productKind: "credits", creditsMicrocredits: 5000000 })).toContain("credits");
        useLocaleStore.setState({ locale: "zh-CN" });
        expect([30, 90, 365, 7, 0].map(formatStorageDuration)).toEqual(["1 个月", "3 个月", "1 年", "7 天", "永久有效"]);
    } finally {
        useLocaleStore.setState({ locale });
    }
});
