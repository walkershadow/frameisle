import type { CreditBalance } from "@/services/api/wallet";
// Keep int64 amounts exact, including values above JavaScript's safe integer limit.
export function formatMicrocreditsExact(value: string): string {
    const amount = BigInt(value);
    const zero = BigInt(0);
    const scale = BigInt(1000000);
    const absolute = amount < zero ? -amount : amount;
    const fraction = (absolute % scale).toString().padStart(6, "0").replace(/0+$/, "");
    return `${amount < zero ? "-" : ""}${absolute / scale}${fraction ? `.${fraction}` : ""}`;
}

export function isReward(kind: string) {
    return kind === "reward_monthly" || kind === "reward_topup";
}
export function splitGrants(balance?: CreditBalance | null) {
    const gift = { available: BigInt(0), reserved: BigInt(0) };
    const rewards = { ...gift };
    for (const grant of balance?.grants || []) {
        const bucket = isReward(grant.kind) ? rewards : gift;
        bucket.available += BigInt(grant.available);
        bucket.reserved += BigInt(grant.reserved);
    }
    return { gift, rewards };
}

export function groupedMicrocredits(value: string) {
    const [whole, decimal] = formatMicrocreditsExact(value).split(".");
    return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (decimal ? "." + decimal : "");
}
