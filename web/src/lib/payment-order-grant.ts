import { formatCredits } from "@/constant/credits";
import { translate } from "@/i18n";
import { formatStorageCapacity, formatStorageDuration } from "@/lib/account-storage-usage";
import type { PaymentOrder } from "@/services/api/payments";

/** 订单发放的权益描述：积分数量或扩容容量与有效期。 */
export function paymentOrderGrantLabel(order: Pick<PaymentOrder, "productKind" | "creditsMicrocredits" | "storageBytes" | "storageDurationDays">) {
    if (order.productKind === "storage") return `${formatStorageCapacity(order.storageBytes || 0)} ${translate("account.wallet.storage")} · ${formatStorageDuration(order.storageDurationDays || 0)}`;
    return translate("account.wallet.topup.creditsValue", { amount: formatCredits(order.creditsMicrocredits, 6) });
}
