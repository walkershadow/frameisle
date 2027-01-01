import { afterAll, expect, test } from "bun:test";
import { Window } from "happy-dom";

const dom = new Window({ url: "https://example.org/create", settings: { disableIframePageLoading: true, disableCSSFileLoading: true, disableJavaScriptFileLoading: true } });
const original = new Map<string, PropertyDescriptor | undefined>();
for (const key of [
    "window",
    "document",
    "location",
    "navigator",
    "localStorage",
    "HTMLElement",
    "HTMLInputElement",
    "HTMLTextAreaElement",
    "HTMLButtonElement",
    "HTMLBodyElement",
    "HTMLHtmlElement",
    "SVGElement",
    "Node",
    "Element",
    "Event",
    "MouseEvent",
    "ShadowRoot",
    "MutationObserver",
    "ResizeObserver",
    "getComputedStyle",
    "requestAnimationFrame",
    "cancelAnimationFrame",
    "matchMedia",
]) {
    original.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    const value = Reflect.get(dom, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: key === "window" ? dom : typeof value === "function" && /^[a-z]/.test(key) ? value.bind(dom) : value });
}
const { createRoot } = await import("react-dom/client");
const { flushSync } = await import("react-dom");
const { MemoryRouter } = await import("react-router");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { AssetLibraryPickerModal } = await import("@/components/assets/asset-library-picker-modal");
const { CanvasPoseLibraryModal } = await import("@/components/canvas/canvas-pose-library-modal");
const { useUserStore } = await import("@/stores/use-user-store");
const { i18n } = await import("@/i18n");
const initialLanguage = i18n.language;
const initialUser = useUserStore.getState().user;
const container = document.body.appendChild(document.createElement("div"));
const root = createRoot(container);
const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
function render(node: React.ReactNode) {
    flushSync(() =>
        root.render(
            <MemoryRouter>
                <QueryClientProvider client={client}>{node}</QueryClientProvider>
            </MemoryRouter>,
        ),
    );
}
afterAll(async () => {
    root.unmount();
    client.clear();
    useUserStore.setState({ user: initialUser });
    await i18n.changeLanguage(initialLanguage);
    await new Promise<void>((resolve) => dom.requestAnimationFrame(() => resolve()));
    dom.close();
    for (const [key, descriptor] of original) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
    }
});
test("personal image pickers expose the gallery without a canvas callback, and text-only pickers do not", async () => {
    await i18n.changeLanguage("en-US");
    const picker = { open: true, remoteLibrary: true, acceptRemoteItems: true, items: [], categoryLabels: {}, onConfirm: () => {}, onClose: () => {} };
    render(<AssetLibraryPickerModal {...picker} />);
    const entry = () => Array.from(document.querySelectorAll("button")).find((b) => b.textContent === "Inspiration gallery");
    expect(entry()).toBeDefined();
    await import("@/components/reference-gallery-modal");
    entry()?.click();
    for (let attempt = 0; attempt < 60 && !document.querySelector("iframe"); attempt++) await Bun.sleep(15);
    expect(document.querySelector("iframe")?.title).toBe("AI Girls Gallery");
    expect(document.body.textContent).toContain("Favorites");
    const click = (label: string) => {
        const button = Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.trim() === label);
        expect(button).toBeDefined();
        flushSync(() => button!.click());
    };
    click("Scenes");
    click("Rural life");
    click("Preview mix");
    expect(document.body.textContent).toContain("Add to library and select");
    expect(document.body.textContent).not.toContain("Import into new canvas");
    render(null);
    let invoked = false;
    render(
        <AssetLibraryPickerModal
            {...picker}
            onGallery={() => {
                invoked = true;
            }}
        />,
    );
    entry()?.click();
    expect(invoked).toBe(true);
    render(<AssetLibraryPickerModal {...picker} remoteKind="text" />);
    expect(entry()).toBeUndefined();
    await i18n.changeLanguage("zh-CN");
    render(<AssetLibraryPickerModal {...picker} />);
    expect(document.body.textContent).toContain("灵感图库");
    render(null);
});
test("online references follow locale and only admins get the management link", async () => {
    const modal = <CanvasPoseLibraryModal open onClose={() => {}} onGallery={() => {}} onInsert={async () => {}} />;
    for (const role of ["user", "admin"] as const) {
        await i18n.changeLanguage("en-US");
        useUserStore.setState({ user: { id: role, role } as NonNullable<typeof initialUser> });
        client.setQueryData(["pose-library", role, "", "", "", ""], { pages: [{ poses: [], total: 0, page: 1, pageSize: 24 }], pageParams: [1] });
        render(modal);
        expect(document.body.textContent).toContain("View online references");
        expect(Boolean(document.querySelector('a[href="/admin/pose-library"]'))).toBe(role === "admin");
        render(null);
    }
    client.setQueryData(["pose-library", "admin", "", "", "", ""], { pages: [{ poses: [], total: 0, page: 1, pageSize: 24, facets: { systems: [{ name: "Standing", count: 1 }], categories: [], angles: [] } }], pageParams: [1] });
    render(modal);
    expect(document.querySelector(".pose-side")?.textContent).toContain("More poses");
    render(null);
    await i18n.changeLanguage("zh-CN");
    render(modal);
    expect(document.querySelector(".pose-side")?.textContent).toContain("更多姿势");
    render(null);
});
