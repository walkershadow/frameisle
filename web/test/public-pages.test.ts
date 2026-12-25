import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { Window } from "happy-dom";
import { publicPages, renderPublicPage } from "../build/public-pages";
import { comparisons, comparisonSection, pricingFaq, savings } from "../build/public-pricing";

describe("crawlable public pages", () => {
    test("prices are server included from guest projection, not a baked model list", () => {
        for (const view of ["models", "pricing"]) {
            const html = renderPublicPage(publicPages.find((page) => page.path === `/${view}`)!);
            expect(html).toContain(`<!--#include virtual="/api/public/model-catalog/html?view=${view}" -->`);
            expect(html).toContain("Public prices are temporarily unavailable");
            expect(html).not.toContain("Seedance 2.5 flash");
        }
    });
    for (const page of publicPages) {
        test(`${page.path} contains usable content without JavaScript`, async () => {
            const dom = new Window({ settings: { disableJavaScriptFileLoading: true } });
            try {
                dom.document.write(renderPublicPage(page));
                const doc = dom.document;
                expect(doc.documentElement.lang).toBe("en");
                expect(doc.title).toBe(page.title);
                expect(doc.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe(`https://frameisle.xprismai.com${page.path}`);
                expect(doc.querySelector('link[rel="icon"][href="/frameisle-logo.png"]')?.getAttribute("type")).toBe("image/png");
                expect(doc.querySelector('link[rel="icon"][href="/favicon.ico"]')?.getAttribute("type")).toBe("image/x-icon");
                expect(doc.querySelector("h1")?.textContent).toBeTruthy();
                expect(doc.querySelector('meta[property="og:description"]')?.getAttribute("content")).toBe(page.description);
                expect(doc.querySelector('meta[name="twitter:card"]')).not.toBeNull();
                const schema = JSON.parse(doc.querySelector('script[type="application/ld+json"]')!.textContent!);
                const hasPricing = page.path === "/models" || page.path === "/pricing";
                expect(schema["@graph"].map((entry: { "@type": string }) => entry["@type"])).toEqual([...(hasPricing ? ["FAQPage"] : []), "Organization", "SoftwareApplication"]);
                if (hasPricing) {
                    expect(schema["@graph"][0].mainEntity.map((item: { acceptedAnswer: { text: string } }) => item.acceptedAnswer.text)).toEqual(pricingFaq.map((item) => item.answer));
                    for (const item of pricingFaq) expect(doc.body.textContent).toContain(item.answer);
                    expect(doc.querySelectorAll(".comparison-card").length).toBe(3);
                }
                const scripts = doc.querySelectorAll('script:not([type="application/ld+json"])');
                expect(scripts.length).toBe(1);
                expect(scripts[0].getAttribute("src")).toBe("/src/promotion.ts");
                expect(scripts[0].getAttribute("type")).toBe("module");
                expect(doc.querySelector('a[href="https://ai-creator.xprismai.com"]')).not.toBeNull();
            } finally {
                await dom.happyDOM.abort();
            }
        });
    }
    test("API docs expose REST generation and recovery without JavaScript", () => {
        const html = renderPublicPage(publicPages.find((page) => page.path === "/docs/api")!);
        for (const text of ["/v1/videos", "/v1/images/generations", "/v1/chat/completions", "Bearer", "Idempotency-Key", "/v1/images/requests/", "/v1/chat/requests/"]) expect(html).toContain(text);
        const nginx = readFileSync(new URL("../../nginx.conf", import.meta.url), "utf8");
        expect(nginx).toContain("location = /docs/api { try_files /public-pages/api.html =404; }");
        for (const page of publicPages) expect(renderPublicPage(page)).toContain('href="/docs/api"');
    });
    test("approved comparisons preserve duration, cost allocation and proportional bars", () => {
        expect(comparisons.map((item) => [item.seconds, item.credits])).toEqual([
            [10, 50],
            [15, 80],
            [30, 280],
        ]);
        expect(savings(0.5, 2.4)).toBe("79.2");
        expect(savings(0.8, 3.6)).toBe("77.8");
        expect(savings(2.8, (210 * 39) / 1000)).toBe("65.8");
        const html = comparisonSection();
        expect(html).toContain("width:20.83%");
        expect(html).toContain("width:34.19%");
        expect(html).toContain("snapshot");
        expect(html).toContain("Public rates are rounded");
        expect(html).toContain("$0.98");
        expect(html).not.toContain("$0.97");
    });
    test("MCP docs describe the real endpoint and credential mechanism", () => {
        const html = renderPublicPage(publicPages.find((page) => page.path === "/docs/mcp")!);
        for (const text of ["https://frameisle.xprismai.com/mcp", "Bearer", "Streamable HTTP", "list_models", "recover_request", "get_result"]) expect(html).toContain(text);
    });

    test("favicon.ico is a Windows icon, and the gradient F PNG stays in place", () => {
        const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
        const ico = readFileSync(new URL("../public/favicon.ico", import.meta.url));
        const logo = readFileSync(new URL("../public/frameisle-logo.png", import.meta.url));
        expect([...logo.subarray(0, 8)]).toEqual(pngSignature);
        expect(logo.readUInt32BE(16)).toBe(400);
        expect(logo.readUInt32BE(20)).toBe(400);
        expect([...ico.subarray(0, 4)]).toEqual([0x00, 0x00, 0x01, 0x00]);
        const head = ico.subarray(0, 64).toString("latin1").toLowerCase();
        expect(head.includes("<html") || head.includes("<!doctype") || head.includes("<meta")).toBe(false);
        const count = ico.readUInt16LE(4);
        expect(count).toBeGreaterThan(0);
        const widths: number[] = [];
        for (let index = 0; index < count; index += 1) {
            const entry = 6 + index * 16;
            const width = ico[entry] || 256;
            const height = ico[entry + 1] || 256;
            expect(width).toBe(height);
            const size = ico.readUInt32LE(entry + 8);
            const offset = ico.readUInt32LE(entry + 12);
            const image = ico.subarray(offset, offset + size);
            const png = [...image.subarray(0, 8)].every((byte, byteIndex) => byte === pngSignature[byteIndex]);
            const bmp = image.length >= 4 && image.readUInt32LE(0) === 40;
            expect(png || bmp).toBe(true);
            expect(image.subarray(0, 16).toString("latin1").includes("<")).toBe(false);
            widths.push(width);
        }
        expect(widths).toContain(48);
        expect(Math.max(...widths)).toBeGreaterThan(48);
    });
});
