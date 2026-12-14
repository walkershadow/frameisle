import { afterAll, afterEach, expect, test } from "bun:test";
import { Window } from "happy-dom";
const dom = new Window({ url: "http://localhost/" });
for (const key of ["window", "document", "navigator", "HTMLElement", "Element", "Node", "SVGElement", "ShadowRoot", "Event", "CustomEvent", "ResizeObserver", "MutationObserver"] as const)
    Object.defineProperty(globalThis, key, { configurable: true, value: key === "window" ? dom : dom[key] });
Object.assign(globalThis, { getComputedStyle: dom.getComputedStyle.bind(dom), requestAnimationFrame: dom.requestAnimationFrame.bind(dom), cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom), IS_REACT_ACT_ENVIRONMENT: true });
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { MemoryRouter } = await import("react-router");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { apiClient } = await import("../../src/services/api/request");
const { CreationGiftTrial } = await import("../../src/pages/create/creation-gift-trial");
const { default: ModelsPage } = await import("../../src/pages/discover/models-page");
const { defaultConfig, createModelChannel } = await import("../../src/stores/use-config-store");
const { defaultModelCapabilityConfig } = await import("../../src/lib/model-capabilities");
const { useUserStore } = await import("../../src/stores/use-user-store");
const { useLocaleStore } = await import("../../src/stores/use-locale-store");
const { trackCreationEvent } = await import("../../src/services/creation-events");
const roots: ReturnType<typeof createRoot>[] = [];
const clients: InstanceType<typeof QueryClient>[] = [];
const originalAdapter = apiClient.defaults.adapter;
afterEach(async () => {
    for (const root of roots.splice(0)) await act(async () => root.unmount());
    for (const client of clients.splice(0)) client.clear();
    document.body.innerHTML = "";
    apiClient.defaults.adapter = originalAdapter;
});
afterAll(() => dom.happyDOM.abort());
const model = "system::sora-2";
const config = {
    ...defaultConfig,
    channels: [
        createModelChannel({
            id: "system",
            scope: "system",
            models: ["sora-2"],
            modelCosts: [
                { model: "sora-2", channelModelId: "MODEL_1", capability: "video", protocol: "openai-video", capabilityConfig: defaultModelCapabilityConfig("openai-video", "sora-2"), billingMode: "fixed_request", unitPriceMicrocredits: 50000000 },
            ],
        }),
    ],
    videoModel: model,
};
const balance = {
    unit: "microcredits" as const,
    microcredits_per_point: "1000000",
    timezone: "UTC" as const,
    as_of: new Date().toISOString(),
    ordinary: { available: "0", reserved: "0" },
    restricted: { available: "50000000", reserved: "0" },
    grants: [
        {
            id: "grant",
            kind: "daily",
            business_day: "2026-12-14",
            starts_at: new Date(Date.now() - 60000).toISOString(),
            expires_at: new Date(Date.now() + 60000).toISOString(),
            scope: { capabilities: ["video"], modelIds: ["MODEL_1"] },
            available: "50000000",
            reserved: "0",
            consumed: "0",
            expired: "0",
        },
    ],
};
async function mount(node: React.ReactNode) {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    roots.push(root);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    clients.push(client);
    await act(async () => {
        root.render(
            <QueryClientProvider client={client}>
                <MemoryRouter>{node}</MemoryRouter>
            </QueryClientProvider>,
        );
        await new Promise((resolve) => setTimeout(resolve, 30));
    });
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 30));
    });
    return host;
}
test("affordable example fills a draft without submitting a task", async () => {
    useUserStore.setState({ user: null });
    const paths: string[] = [];
    apiClient.defaults.adapter = async (req) => {
        paths.push(req.url!);
        return { config: req, status: 200, statusText: "OK", headers: {}, data: { code: 0, data: { quote: { amountMicrocredits: 50000000 } } } };
    };
    let selection: unknown;
    const host = await mount(
        <CreationGiftTrial
            config={config}
            balance={balance}
            onSelect={(value) => {
                selection = value;
            }}
        />,
    );
    const button = host.querySelector("button");
    expect(button).not.toBeNull();
    await act(async () => button!.click());
    expect(selection).toMatchObject({ model, amount: 50000000 });
    expect(paths.length).toBeGreaterThan(0);
    expect(paths.every((path) => path.includes("quote"))).toBe(true);
});
test("insufficient and expired gifts never advertise a free example", async () => {
    apiClient.defaults.adapter = async (req) => ({ config: req, status: 200, statusText: "OK", headers: {}, data: { code: 0, data: { quote: { amountMicrocredits: 60000000 } } } });
    const host = await mount(
        <CreationGiftTrial
            config={config}
            balance={balance}
            onSelect={() => {
                throw new Error("must not select");
            }}
        />,
    );
    expect(host.querySelector("button")).toBeNull();
    expect(host.querySelector('a[href="/models"]')).not.toBeNull();
    const expired = { ...balance, grants: balance.grants.map((grant) => ({ ...grant, expires_at: new Date(Date.now() - 1).toISOString() })) };
    const second = await mount(<CreationGiftTrial config={config} balance={expired} onSelect={() => {}} />);
    expect(second.querySelector("aside")).toBeNull();
});
test("manual gifts only advertise examples for their exact model scope", async () => {
    apiClient.defaults.adapter = async (req) => ({ config: req, status: 200, statusText: "OK", headers: {}, data: { code: 0, data: { quote: { amountMicrocredits: 50000000 } } } });
    const manual = { ...balance, grants: balance.grants.map((grant) => ({ ...grant, kind: "manual", scope: { capabilities: [], modelIds: ["MODEL_1"] } })) };
    const host = await mount(<CreationGiftTrial config={config} balance={manual} onSelect={() => {}} />);
    expect(host.querySelector("button")).not.toBeNull();
    const imageOnly = { ...manual, grants: manual.grants.map((grant) => ({ ...grant, scope: { capabilities: [], modelIds: ["IMAGE_ONLY"] } })) };
    const second = await mount(<CreationGiftTrial config={config} balance={imageOnly} onSelect={() => {}} />);
    expect(second.querySelector("aside")).toBeNull();
});
test("recommendations start with two cards and expand/collapse", async () => {
    useLocaleStore.setState({ locale: "en-US" });
    apiClient.defaults.adapter = async (req) => ({
        config: req,
        status: 200,
        statusText: "OK",
        headers: {},
        data: {
            code: 0,
            data: { channels: [{ id: "c", models: [1, 2, 3, 4].map((id) => ({ id: String(id), modelKey: `video-${id}`, displayName: "Video", capability: "video", available: true, tags: [{ text: "Recommended", color: "purple" }], priceTiers: [] })) }] },
        },
    });
    const host = await mount(<ModelsPage />);
    const section = host.querySelector(".discover-recommendations")!;
    expect(section).not.toBeNull();
    expect(section.querySelectorAll(".discover-model-card").length).toBe(2);
    await act(async () => section.querySelector("button")!.click());
    expect(section.querySelectorAll(".discover-model-card").length).toBe(4);
    await act(async () => section.querySelector("button")!.click());
    expect(section.querySelectorAll(".discover-model-card").length).toBe(2);
});

test("funnel events contain only safe fields and do not cross accounts", async () => {
    const user = { id: "user-a", username: "fixture", displayName: "fixture", role: "user" as const, status: "active" as const };
    useUserStore.setState({ user });
    const sent: Record<string, unknown>[] = [];
    apiClient.defaults.adapter = async (req) => {
        sent.push(JSON.parse(req.data));
        return { config: req, status: 200, statusText: "OK", headers: {}, data: { code: 0, data: { recorded: true } } };
    };
    trackCreationEvent(config, model, { event: "model_selected", capability: "video" });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(sent[0]).toMatchObject({ event: "model_selected", modelId: "MODEL_1", capability: "video" });
    expect(Object.keys(sent[0]).sort()).toEqual(["capability", "event", "id", "modelId"]);
    trackCreationEvent(config, model, { event: "model_selected", capability: "video" });
    useUserStore.setState({ user: { ...user, id: "user-b" } });
    trackCreationEvent(config, model, { event: "submit_failed", capability: "video", attemptId: "original-attempt", reason: "request_failed" }, "user-a");
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(sent.length).toBe(1);
    Object.defineProperty(navigator, "globalPrivacyControl", { configurable: true, value: true });
    trackCreationEvent(config, model, { event: "model_selected", capability: "video" });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(sent.length).toBe(1);
    Object.defineProperty(navigator, "globalPrivacyControl", { configurable: true, value: false });
    useUserStore.setState({ user: null });
});
