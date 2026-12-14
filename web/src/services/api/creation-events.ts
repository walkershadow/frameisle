import { http } from "./request";

export type CreationEvent = {
    id: string;
    event: "gift_shown" | "trial_selected" | "model_selected" | "generate_clicked" | "submit_accepted" | "submit_failed";
    capability: "video" | "image" | "text";
    attemptId?: string;
    modelId?: string;
    taskId?: string;
    reason?:
        "busy" | "not_ready" | "no_model" | "invalid_settings" | "references_adjusting" | "runtime_load" | "skill_context" | "insufficient_credits" | "request_failed" | "cancelled" | "network" | "rate_limited" | "model_unavailable" | "permission_denied";
};
export function recordCreationEvent(event: CreationEvent) {
    return http.post("/creation/events", event, { timeout: 5000 });
}
export function getUserCreationEvents(userId: string) {
    return http.get<{ events: (CreationEvent & { userId: string; createdAt: string })[] }>(`/admin/users/${encodeURIComponent(userId)}/creation-events`);
}
