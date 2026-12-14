import { http } from "./request";

export type ManualGrantInput = { id: string; amountMicrocredits: number; modelIds: string[]; expiresAt: string; note: string };
export type ManualGrant = {
    id: string;
    userId: string;
    grantedMicrocredits: number;
    availableMicrocredits: number;
    reservedMicrocredits: number;
    consumedMicrocredits: number;
    expiredMicrocredits: number;
    periodStart: string;
    periodEnd: string;
    createdAt: string;
    createdBy: string;
    note?: string;
    scope: { capabilities: string[]; modelIds: string[] };
};
export function getUserRestrictedGrants(userId: string) {
    return http.get<{ grants: ManualGrant[] }>(`/admin/users/${encodeURIComponent(userId)}/restricted-grants`);
}
export function grantUserRestrictedCredits(userId: string, input: ManualGrantInput) {
    return http.post<{ grant: ManualGrant }>(`/admin/users/${encodeURIComponent(userId)}/restricted-grants`, input);
}
