import type { CreationEvent } from "@/services/api/creation-events";

export function creationEventFailureReason(error: unknown): NonNullable<CreationEvent["reason"]> {
    if (!error || typeof error !== "object") return "request_failed";
    const value = error as { reason?: unknown; code?: unknown; name?: unknown };
    const reason = typeof value.reason === "string" ? value.reason : value.code;
    if (reason === "quota_exceeded") return "insufficient_credits";
    if (reason === "rate_limited") return "rate_limited";
    if (["unauthorized", "forbidden"].includes(String(reason))) return "permission_denied";
    if (["model_route_unavailable", "model_price_not_configured", "unavailable", "bad_gateway"].includes(String(reason))) return "model_unavailable";
    if (["invalid_argument", "invalid_model_selection", "model_catalog_mismatch"].includes(String(reason))) return "invalid_settings";
    if (["timeout", "ERR_NETWORK", "ECONNABORTED"].includes(String(reason))) return "network";
    if (value.name === "AbortError") return "cancelled";
    return "request_failed";
}
