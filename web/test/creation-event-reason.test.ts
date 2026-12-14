import { expect, test } from "bun:test";
import { creationEventFailureReason } from "../src/lib/creation-event-reason";

test("funnel failure reasons use machine codes and never retain arbitrary messages", () => {
    expect(creationEventFailureReason({ reason: "quota_exceeded" })).toBe("insufficient_credits");
    expect(creationEventFailureReason({ reason: "rate_limited" })).toBe("rate_limited");
    expect(creationEventFailureReason({ code: "ERR_NETWORK" })).toBe("network");
    expect(creationEventFailureReason({ reason: "model_route_unavailable" })).toBe("model_unavailable");
    expect(creationEventFailureReason({ reason: "forbidden" })).toBe("permission_denied");
    expect(creationEventFailureReason(new Error("private prompt https://secret.example/token"))).toBe("request_failed");
});
