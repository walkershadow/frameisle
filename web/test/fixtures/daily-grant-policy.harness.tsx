import { afterAll, afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { Window } from "happy-dom";

const dom = new Window({ url: "http://localhost/", settings: { device: { prefersReducedMotion: "reduce" } } });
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
const { DailyGrantPolicyPanel } = await import("../../src/pages/admin/components/daily-grant-policy-panel");
const { http } = await import("../../src/services/api/request");
const policy = { id: "", version: 0, enabled: false, timezone: "UTC", amountMicrocredits: 1234567, capabilities: ["video"], modelIds: [], effectiveFrom: "0001-01-01T00:00:00Z" };
let root: ReturnType<typeof createRoot>;
let host: HTMLDivElement;
let get: ReturnType<typeof spyOn>;
let patch: ReturnType<typeof spyOn>;
beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    get = spyOn(http, "get").mockImplementation(async (path) => (path === "/admin/daily-grant-policy" ? { policy } : { models: [] }));
    patch = spyOn(http, "patch").mockResolvedValue({ policy: { ...policy, version: 1 } });
});
afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    get.mockRestore();
    patch.mockRestore();
});
afterAll(() => {
    dom.happyDOM.abort();
    for (const [key, value] of originals) value ? Object.defineProperty(globalThis, key, value) : Reflect.deleteProperty(globalThis, key);
});
async function settle() {
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 30));
    });
}
async function render() {
    await act(async () =>
        root.render(
            <ConfigProvider theme={{ token: { motion: false } }}>
                <App>
                    <DailyGrantPolicyPanel />
                </App>
            </ConfigProvider>,
        ),
    );
    await settle();
}
async function submit() {
    await act(async () => {
        host.querySelector("form")!.dispatchEvent(new dom.Event("submit", { bubbles: true, cancelable: true }));
    });
    await settle();
}
test("saves a disabled UTC draft with loaded version and exact amount", async () => {
    await render();
    expect(host.textContent).toContain("未启用");
    await submit();
    expect(patch).toHaveBeenCalledTimes(1);
    expect(patch.mock.calls[0][1]).toMatchObject({ enabled: false, timezone: "UTC", version: 0, amountMicrocredits: 1234567, capabilities: ["video"] });
    expect(host.textContent).toContain("版本 1");
    expect(document.querySelector('[role="switch"]')).not.toBeNull();
});
test("administrator can enable daily grants using the same policy form", async () => {
    await render();
    await act(async () => host.querySelector<HTMLButtonElement>('[role="switch"]')!.click());
    await submit();
    expect(patch.mock.calls[0][1]).toMatchObject({ enabled: true, timezone: "UTC", amountMicrocredits: 1234567 });
});
test("load failure prevents save and retry restores form", async () => {
    get.mockImplementationOnce(async () => {
        throw new Error("offline");
    });
    await render();
    expect(host.textContent).toContain("offline");
    expect(host.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(true);
    await submit();
    expect(patch).not.toHaveBeenCalled();
    await act(async () => {
        Array.from(host.querySelectorAll("button"))
            .find((b) => b.textContent?.includes("重新读取"))!
            .click();
    });
    await settle();
    expect(host.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(false);
});
test("save failure never advances policy version", async () => {
    patch.mockImplementation(async () => {
        throw new Error("配置已更新，请重新读取后保存");
    });
    await render();
    await submit();
    expect(host.textContent).toContain("版本 0");
    expect(document.body.textContent).toContain("配置已更新");
});
test("catalog failure is distinct from policy failure and cannot overwrite model restrictions", async () => {
    get.mockImplementation(async (path) => {
        if (path === "/admin/daily-grant-policy") return { policy };
        throw new Error("catalog unavailable");
    });
    await render();
    expect(host.textContent).toContain("模型目录读取失败：catalog unavailable");
    expect(host.textContent).toContain("版本 0");
    await submit();
    expect(patch).not.toHaveBeenCalled();
});
test("selected model shows its exact key while saving its stable ID", async () => {
    get.mockImplementation(async (path) => (path === "/admin/daily-grant-policy" ? { policy: { ...policy, modelIds: ["MODEL_1"] } } : { models: [{ id: "MODEL_1", modelKey: "mb-seedance2.5-count", displayName: "Seedance 2.5", channelName: "outsea" }] }));
    await render();
    expect(host.textContent).toContain("mb-seedance2.5-count · Seedance 2.5");
    await submit();
    expect(patch.mock.calls[0][1]).toMatchObject({ modelIds: ["MODEL_1"], enabled: false });
});

test("monthly rewards form saves the displayed tiers and current version", async () => {
    const { RewardSettings } = await import("../../src/pages/admin/payments/reward-settings");
    const data = {
        version: 3,
        enabled: false,
        tiers: [
            { threshold: 300000, bonus: 30000 },
            { threshold: 500000, bonus: 50000 },
        ],
        effectiveFrom: "2026-12-01T00:00:00Z",
    };
    get.mockResolvedValue(data);
    patch.mockResolvedValue({ ...data, enabled: true, version: 4 });
    await act(async () =>
        root.render(
            <App>
                <RewardSettings />
            </App>,
        ),
    );
    await settle();
    await act(async () => host.querySelector<HTMLButtonElement>('[role="switch"]')!.click());
    await submit();
    expect(patch.mock.calls[0]).toEqual(["/admin/reward-policy", { version: 3, enabled: true, tiers: data.tiers }]);
    expect(host.textContent).toContain("v4");
});
