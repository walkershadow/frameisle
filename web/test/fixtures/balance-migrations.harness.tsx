import { afterAll, afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { Window } from "happy-dom";
const dom = new Window({ url: "http://localhost/" });
const originals = new Map<string, PropertyDescriptor | undefined>();
for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    localStorage: dom.localStorage,
    HTMLElement: dom.HTMLElement,
    HTMLBodyElement: dom.HTMLBodyElement,
    HTMLHtmlElement: dom.HTMLHtmlElement,
    HTMLInputElement: dom.HTMLInputElement,
    HTMLTextAreaElement: dom.HTMLTextAreaElement,
    Element: dom.Element,
    Node: dom.Node,
    SVGElement: dom.SVGElement,
    ShadowRoot: dom.ShadowRoot,
    DocumentFragment: dom.DocumentFragment,
    Event: dom.Event,
    InputEvent: dom.InputEvent,
    MouseEvent: dom.MouseEvent,
    CustomEvent: dom.CustomEvent,
    MutationObserver: dom.MutationObserver,
    ResizeObserver: dom.ResizeObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
})) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { App, ConfigProvider } = await import("antd");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { BalanceMigrationPanel } = await import("../../src/components/layout/balance-migration-panel");
const { AdminBalanceMigrationPanel } = await import("../../src/pages/admin/components/admin-balance-migration-panel");
const { http } = await import("../../src/services/api/request");
const { useUserStore } = await import("../../src/stores/use-user-store");
const { setActiveUserScope } = await import("../../src/lib/user-scope");
const { i18n } = await import("../../src/i18n");
let root: ReturnType<typeof createRoot>;
let client: InstanceType<typeof QueryClient>;
let host: HTMLDivElement;
let get: ReturnType<typeof spyOn>;
let post: ReturnType<typeof spyOn>;
let patch: ReturnType<typeof spyOn>;
let refreshed = 0;
const eligibility = { authorizationVersion: 1, consumedVersion: 1, successfulCount: 1, activeMigrationId: "migration", version: 7 };
beforeEach(async () => {
    await i18n.changeLanguage("en-US");
    setActiveUserScope("user");
    useUserStore.getState().setUser({ id: "user", username: "user", displayName: "user", role: "user", status: "active" });
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    get = spyOn(http, "get").mockResolvedValue({ enabled: false, eligibility, migrations: [{ id: "migration", status: "destination_credited", paidQuota: "1", targetMicrocredits: "200" }] });
    post = spyOn(http, "post").mockResolvedValue({});
    patch = spyOn(http, "patch").mockResolvedValue({});
    refreshed = 0;
});
afterEach(async () => {
    await act(async () => root.unmount());
    client.clear();
    host.remove();
    get.mockRestore();
    post.mockRestore();
    patch.mockRestore();
});
afterAll(() => {
    dom.happyDOM.abort();
    for (const [key, value] of originals) value ? Object.defineProperty(globalThis, key, value) : Reflect.deleteProperty(globalThis, key);
});
async function settle() {
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
    });
}
async function render(admin = false) {
    await act(async () =>
        root.render(
            <ConfigProvider theme={{ token: { motion: false } }}>
                <App>
                    <QueryClientProvider client={client}>
                        {admin ? (
                            <AdminBalanceMigrationPanel userId="user" />
                        ) : (
                            <BalanceMigrationPanel
                                onChanged={async () => {
                                    refreshed++;
                                }}
                            />
                        )}
                    </QueryClientProvider>
                </App>
            </ConfigProvider>,
        ),
    );
    await settle();
}
test("disabled new admissions still show exact amounts and allow original transfer recovery", async () => {
    await render();
    expect(post).not.toHaveBeenCalled();
    expect(host.textContent).toContain("USD 0.000002 → 0.0002 points");
    const start = Array.from(host.querySelectorAll("button")).find((b) => b.textContent?.includes("Start balance"));
    expect(start).toBeUndefined();
    expect(host.textContent).not.toContain("Start in the old site's wallet");
    const resume = Array.from(host.querySelectorAll("button")).find((b) => b.textContent?.includes("resume this transfer"))!;
    await act(async () => resume.click());
    await settle();
    expect(post.mock.calls[0]?.[0]).toBe("/wallet/migrations/migration/resume");
    expect(refreshed).toBe(1);
});
test("enabled migration does not show a banner to users without records", async () => {
    get.mockResolvedValue({ enabled: true, eligibility, migrations: [] });
    await render();
    expect(host.querySelector('section[aria-label="Balance migration"]')).toBeNull();
    expect(host.textContent).not.toContain("Move your legacy balance");
});

test("admin must provide a reason and uses the loaded authorization version", async () => {
    get.mockResolvedValue({ enabled: false, eligibility: { ...eligibility, activeMigrationId: "" }, migrations: [] });
    await render(true);
    const toggle = host.querySelector<HTMLButtonElement>('button[role="switch"]')!;
    expect(toggle.disabled).toBe(true);
    const input = host.querySelector("input")!;
    await act(async () => {
        Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, "value")!.set!.call(input, "Approved after legacy refund");
        input.dispatchEvent(new dom.Event("input", { bubbles: true }));
        input.dispatchEvent(new dom.Event("change", { bubbles: true }));
    });
    await act(async () => toggle.click());
    await settle();
    expect(patch.mock.calls[0]?.[0]).toBe("/admin/users/user/balance-migrations");
    expect(patch.mock.calls[0]?.[1]).toEqual({ version: 7, allowed: true, reason: "Approved after legacy refund" });
});

test("released migration can refresh deferred source sync while admissions remain closed", async () => {
    get.mockResolvedValue({ enabled: false, eligibility: { ...eligibility, activeMigrationId: "" }, migrations: [{ id: "migration", status: "released", syncStatus: "deferred" }] });
    await render();
    const resume = Array.from(host.querySelectorAll("button")).find((b) => b.textContent?.includes("resume this transfer"))!;
    expect(resume).toBeDefined();
    get.mockResolvedValue({ enabled: false, eligibility: { ...eligibility, activeMigrationId: "" }, migrations: [{ id: "migration", status: "released", syncStatus: "succeeded" }] });
    await act(async () => resume.click());
    await settle();
    expect(post.mock.calls[0]?.[0]).toBe("/wallet/migrations/migration/resume");
    expect(Array.from(host.querySelectorAll("button")).some((b) => b.textContent?.includes("resume this transfer"))).toBe(false);
});
