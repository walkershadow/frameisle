import { expect, test } from "bun:test";
import { defaultGiftModel, giftCreditModels } from "../src/lib/gift-credit-models";
import { defaultConfig, type AiConfig } from "../src/stores/use-config-store";
import { normalizeCreationComposerPreferences } from "../src/stores/use-creation-preferences-store";
import type { CreditBalance } from "../src/services/api/wallet";

const now = Date.parse("2026-12-14T05:00:00Z");
const config: AiConfig = {
    ...defaultConfig,
    videoModel: "system::paid-video",
    channels: [
        {
            id: "system",
            name: "Platform",
            baseUrl: "/api",
            apiKey: "",
            apiFormat: "openai",
            scope: "system",
            models: ["paid-video", "gift-video", "wb-seedance-2-fast"],
            modelCosts: ["paid-video", "gift-video", "wb-seedance-2-fast"].map((model) => ({ model, channelModelId: `id-${model}`, capability: "video", billingMode: "fixed_request", unitPriceMicrocredits: 1 })),
        },
        { id: "custom", name: "Custom", baseUrl: "https://example.com", apiKey: "", apiFormat: "openai", scope: "user", models: ["gift-video"] },
    ],
};
const balance: CreditBalance = {
    unit: "microcredits",
    microcredits_per_point: "1000000",
    timezone: "UTC",
    as_of: new Date(now).toISOString(),
    ordinary: { available: "0", reserved: "0" },
    restricted: { available: "50000000", reserved: "0" },
    grants: [
        {
            id: "g",
            kind: "daily",
            business_day: "2026-12-14",
            starts_at: "2026-12-14T00:00:00Z",
            expires_at: "2026-12-15T00:00:00Z",
            scope: { capabilities: ["video"], modelIds: ["id-gift-video"] },
            available: "50000000",
            reserved: "0",
            consumed: "0",
            expired: "0",
        },
    ],
};

test("gift scope matches exact system channel ID and capability, never a same-name custom model", () => {
    expect(giftCreditModels(config, balance, "video", now)).toEqual(["system::gift-video"]);
    expect(giftCreditModels(config, balance, "image", now)).toEqual([]);
    const wrongCapability = structuredClone(balance);
    wrongCapability.grants[0].scope.capabilities = ["image"];
    expect(giftCreditModels(config, wrongCapability, "video", now)).toEqual([]);
});

test("pending, expired, exhausted and empty scopes do not advertise spendable gifts", () => {
    expect(giftCreditModels(config, balance, "video", Date.parse(balance.grants[0].expires_at))).toEqual([]);
    expect(giftCreditModels(config, balance, "video", Date.parse(balance.grants[0].starts_at) - 1)).toEqual([]);
    const exhausted = structuredClone(balance);
    exhausted.grants[0].available = "0";
    expect(giftCreditModels(config, exhausted, "video", now)).toEqual([]);
    exhausted.grants[0].available = "1";
    exhausted.grants[0].scope = { capabilities: [], modelIds: [] };
    expect(giftCreditModels(config, exhausted, "video", now)).toEqual([]);
});

test("capability-wide gifts include all eligible platform routes; model-only scopes are supported", () => {
    const broad = structuredClone(balance);
    broad.grants[0].scope.modelIds = [];
    expect(giftCreditModels(config, broad, "video", now)).toHaveLength(3);
    broad.grants[0].scope = { capabilities: [], modelIds: ["id-gift-video"] };
    expect(giftCreditModels(config, broad, "video", now)).toEqual(["system::gift-video"]);
});

test("default prefers gift, falls back to wb-seedance-2-fast, preserves a user's explicit choice", () => {
    const eligible = giftCreditModels(config, balance, "video", now);
    expect(defaultGiftModel(config, "video", eligible)).toBe("system::gift-video");
    expect(defaultGiftModel(config, "video", [])).toBe("system::wb-seedance-2-fast");
    expect(defaultGiftModel(config, "video", eligible, "system::paid-video")).toBe("system::paid-video");
    expect(defaultGiftModel(config, "video", eligible, "removed::video")).toBe("system::gift-video");
    expect(defaultGiftModel({ ...config, channels: [] }, "video", [])).toBe("");
    expect(normalizeCreationComposerPreferences({ video: { model: "system::paid-video", seconds: "5" } }).video).toEqual({ model: "system::paid-video", seconds: "5" });
});

test("Rewards do not activate the Gift trial or model filter", () => {
    const rewards = structuredClone(balance);
    for (const kind of ["reward_monthly", "reward_topup"]) {
        rewards.grants[0].kind = kind;
        expect(giftCreditModels(config, rewards, "video", now)).toEqual([]);
    }
});
