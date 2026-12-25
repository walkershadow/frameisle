import { afterAll, afterEach, beforeEach, expect, test } from "bun:test";
import { Window } from "happy-dom";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { contactMessages } from "../src/i18n/contact-messages";

const dom = new Window({ url: "https://frameisle.example/create", width: 1200, height: 800 });
const globals = new Map<string, PropertyDescriptor | undefined>();
for (const [key, value] of Object.entries({ window: dom, document: dom.document, navigator: dom.navigator, HTMLElement: dom.HTMLElement, Node: dom.Node, IS_REACT_ACT_ENVIRONMENT: true })) {
    globals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { ContactWidget } = await import("../src/components/layout/contact-widget");
const i18n = createInstance();
await i18n.init({ lng: "en-US", resources: Object.fromEntries(Object.entries(contactMessages).map(([language, contact]) => [language, { translation: { contact } }])) });
let root: ReturnType<typeof createRoot>;
beforeEach(async () => {
    dom.happyDOM.setWindowSize({ width: 1200, height: 800 });
    await i18n.changeLanguage("en-US");
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => {
        root.render(
            <I18nextProvider i18n={i18n}>
                <ContactWidget />
            </I18nextProvider>,
        );
    });
});
afterEach(async () => {
    await act(async () => {
        root.unmount();
    });
    document.body.innerHTML = "";
});
afterAll(() => {
    for (const [key, descriptor] of globals) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
    }
    dom.happyDOM.abort();
});
const trigger = () => document.querySelector<HTMLButtonElement>(".contact-widget-trigger")!;

test("contact opens the supplied Telegram, switches language and closes with Escape", async () => {
    await act(async () => {
        trigger().click();
    });
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    const link = document.querySelector<HTMLAnchorElement>(".contact-widget-panel a")!;
    expect(link.href).toBe("https://t.me/OHMY1000");
    expect(link.rel).toBe("noopener noreferrer");
    expect(trigger().textContent).toContain("Contact us");
    await act(async () => {
        await i18n.changeLanguage("zh-CN");
    });
    expect(trigger().textContent).toContain("联系我们");
    await act(async () => {
        document.dispatchEvent(new dom.KeyboardEvent("keydown", { key: "Escape", bubbles: true }) as unknown as Event);
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(trigger());
});

test("dragging stays on screen and does not open contact details", async () => {
    const button = trigger();
    button.setPointerCapture = () => {};
    button.releasePointerCapture = () => {};
    const pointer = async (type: string, x: number, y: number) => {
        await act(async () => {
            button.dispatchEvent(new dom.PointerEvent(type, { pointerId: 1, button: 0, clientX: x, clientY: y, bubbles: true }) as unknown as Event);
        });
    };
    await pointer("pointerdown", 1100, 520);
    await pointer("pointermove", -1000, -1000);
    await pointer("pointerup", -1000, -1000);
    await act(async () => {
        button.dispatchEvent(new dom.MouseEvent("click", { detail: 1, bubbles: true }) as unknown as Event);
    });
    expect(button.style.left).toBe("12px");
    expect(button.style.top).toBe("12px");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await act(async () => {
        button.dispatchEvent(new dom.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }) as unknown as Event);
    });
    expect(button.style.left).toBe("28px");
});

test("mobile resize keeps the trigger and contact panel within the viewport", async () => {
    await act(async () => {
        dom.happyDOM.setWindowSize({ width: 360, height: 640 });
        window.dispatchEvent(new dom.Event("resize") as unknown as Event);
    });
    expect(parseFloat(trigger().style.left) + 84).toBeLessThanOrEqual(348);
    await act(async () => {
        trigger().click();
    });
    const panel = document.querySelector<HTMLElement>(".contact-widget-panel")!;
    expect(parseFloat(panel.style.left) + parseFloat(panel.style.width)).toBeLessThanOrEqual(348);
    await act(async () => {
        document.body.dispatchEvent(new dom.PointerEvent("pointerdown", { bubbles: true }) as unknown as Event);
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
});
