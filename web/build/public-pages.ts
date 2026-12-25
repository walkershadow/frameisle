import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import type { Plugin } from "vite";
import { resolve } from "node:path";
import { agentSetup, docContent, mcpConfig } from "../src/pages/discover/docs-content";

import { comparisonSection, creditNotice, faqSection, pricingFaq } from "./public-pricing";

const origin = "https://frameisle.xprismai.com";
// Update only when the public content changes, never on each build or crawl.
const lastmod = "2026-12-25";
const description = "FrameIsle is an AI canvas workbench for video, image and text creation, with API and MCP access for agents.";
const escape = (value: string) => value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
const markdown = (value: string) => renderToStaticMarkup(createElement(ReactMarkdown, { children: value }));

// Nginx SSI resolves this anonymous projection at request time; prices are never
// baked into an image or fetched using an administrator's credentials.
export const catalogInclude = (view: "models" | "pricing") => `<!--#config errmsg="Public prices are temporarily unavailable. Please try again later." --><!--#include virtual="/api/public/model-catalog/html?view=${view}" -->`;

export const publicPages = [
    {
        path: "/",
        file: "public-pages/home.html",
        title: "FrameIsle — AI Canvas Workbench with MCP for Agents",
        description,
        body: `<p class="eyebrow">CREATE WITH MODELS. BUILD WITH AGENTS.</p><h1>Your AI canvas workbench.</h1><p class="lead">Bring video, images and text into one creative workspace. Connect your agents through MCP and use the same platform through an API.</p><p><a class="button" href="/create">Open workspace</a> <a href="/docs/mcp">Connect an agent</a></p><section><h2>From an idea to a connected workflow</h2><div class="grid"><article><h3>Canvas creation</h3><p>Arrange ideas and media on a canvas, create with AI models, and keep your work together.</p></article><article><h3>Video, image and text</h3><p>Explore the <a href="/models">model catalog</a> and choose the capabilities that fit your project.</p></article><article><h3>MCP for agents</h3><p>Discover models, create media and retrieve results through a remote MCP connection.</p></article></div></section>`,
    },
    {
        path: "/docs/api",
        file: "public-pages/api.html",
        title: "FrameIsle API Documentation — Video, Image and Text",
        description: "Use the FrameIsle REST API for model discovery, video, image and text generation, with Bearer authentication and request recovery.",
        body: `<h1>Build with the FrameIsle API</h1><p class="lead">Generate video, images and text through REST endpoints.</p><p><a href="/settings?section=api-keys">Create an API key</a> · <a href="/docs/mcp">Connect an agent through MCP</a></p><h2>Authentication and quickstart</h2>${markdown(docContent("start", false, origin))}<h2>Models and pricing</h2>${markdown(docContent("models", false, origin))}<h2>Video API</h2>${markdown(docContent("videos", false, origin))}<h2>Image API</h2>${markdown(docContent("images", false, origin))}<h2>Text API</h2>${markdown(docContent("text", false, origin))}<h2>Idempotency and recovery</h2>${markdown(docContent("recovery", false, origin))}`,
    },
    {
        path: "/docs/mcp",
        file: "public-pages/mcp.html",
        title: "FrameIsle MCP — Connect AI Agents",
        description: "Connect agents to FrameIsle over Streamable HTTP with a Bearer API key. Discover MCP tools for models, media generation, task recovery and results.",
        body: `<h1>Connect your agent to FrameIsle</h1><p><a href="/settings?section=api-keys">Open API key settings</a></p>${markdown(docContent("start", false, origin))}<h2>Remote MCP connection</h2>${markdown(docContent("mcp", false, origin))}<h2>Agent setup instructions</h2><p>${escape(agentSetup(origin, false))}</p><h2>Client configuration</h2><pre><code>${escape(mcpConfig(origin))}</code></pre><p>Replace the placeholder using your client's private credential settings. Verify with initialize, tools/list, list_models and get_balance before generating paid content.</p><h2>Recover safely</h2>${markdown(docContent("recovery", false, origin))}`,
    },
    {
        path: "/models",
        file: "public-pages/models.html",
        title: "FrameIsle Models — Video, Image and Text Catalog",
        description: "Compare FrameIsle model families and public starting prices. Per-second and per-request rates are listed separately, with links to all model specifications.",
        body: `<h1>Models for your creative workflow</h1><p class="lead">Explore current model families and compare public starting prices by billing unit.</p><p><a href="/app/models">Browse and search the live marketplace — no sign-in required</a>. Use <a href="/pricing">the detailed price list</a> to compare individual models and specifications.</p>${creditNotice}${comparisonSection()}${catalogInclude("models")}${faqSection()}<p><a href="/pricing">All model prices and billing details</a> · <a href="/docs/mcp">Use models through MCP</a></p>`,
    },
    {
        path: "/pricing",
        file: "public-pages/pricing.html",
        title: "FrameIsle Pricing — Model Usage and Credits",
        description: "View public FrameIsle prices for individual video, image and text models, including specifications, per-second and per-request charges, and token rates.",
        body: `<h1>Model prices and specifications</h1><p class="lead">Compare individual models and all published price tiers without signing in.</p><p><a href="/models">Compare model families and starting prices</a> · <a href="/app/models">Search the interactive model marketplace</a></p>${creditNotice}${comparisonSection()}${catalogInclude("pricing")}${faqSection()}<section><h2>How billing works</h2><p>Video can be billed per request or per generated second. Image charges can depend on output count, pixels and reference inputs. Text prices are quoted per million tokens, separately for input, output and cache usage.</p><p>For a per-second video, multiply the applicable rate by the billable duration. A per-request price covers the specified request rather than each second. Always check the specification and reference-input rules; do not compare these units as if they were the same.</p><p>Public prices use the default visitor group. Signed-in account prices may differ. The final submission quote is authoritative. MCP generation consumes credits; payment tools only create pending orders for user payment.</p></section>`,
    },
];

export function renderPublicPage(page: (typeof publicPages)[number], promotionScript = "/src/promotion.ts") {
    const url = origin + (page.path === "/" ? "/" : page.path);
    const hasPricing = page.path === "/models" || page.path === "/pricing";
    const schema = {
        "@context": "https://schema.org",
        "@graph": [
            ...(hasPricing ? [{ "@type": "FAQPage", mainEntity: pricingFaq.map((item) => ({ "@type": "Question", name: item.question, acceptedAnswer: { "@type": "Answer", text: item.answer } })) }] : []),
            { "@type": "Organization", "@id": `${origin}/#organization`, name: "FrameIsle", url: `${origin}/`, logo: `${origin}/frameisle-logo.png`, sameAs: ["https://xprismai.com/frameisle"] },
            { "@type": "SoftwareApplication", name: "FrameIsle", url: `${origin}/`, applicationCategory: "MultimediaApplication", operatingSystem: "Web browser", description, publisher: { "@id": `${origin}/#organization` } },
        ],
    };
    return `<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(page.title)}</title><meta name="description" content="${escape(page.description)}"><link rel="canonical" href="${url}"><link rel="icon" type="image/png" href="/frameisle-logo.png"><link rel="icon" type="image/x-icon" href="/favicon.ico"><meta property="og:type" content="website"><meta property="og:site_name" content="FrameIsle"><meta property="og:locale" content="en_US"><meta property="og:title" content="${escape(page.title)}"><meta property="og:description" content="${escape(page.description)}"><meta property="og:url" content="${url}"><meta property="og:image" content="${origin}/frameisle-logo.png"><meta name="twitter:card" content="summary"><meta name="twitter:title" content="${escape(page.title)}"><meta name="twitter:description" content="${escape(page.description)}"><meta name="twitter:image" content="${origin}/frameisle-logo.png"><script type="application/ld+json">${JSON.stringify(schema).replace(/</g, "\\u003c")}</script><script type="module" src="${escape(promotionScript)}"></script><link rel="stylesheet" href="/public-pages.css"></head><body><header><a class="brand" href="/"><img src="/frameisle-logo.png" width="40" height="40" alt="">FrameIsle</a><nav aria-label="Main navigation"><a href="/models">Models</a><a href="/pricing">Pricing</a><a href="/docs/api">API docs</a><a href="/docs/mcp">MCP docs</a><a href="/create">Workspace</a></nav></header><main>${page.body}</main><footer><p>FrameIsle is the upgraded successor to <a href="https://ai-creator.xprismai.com">AI Creator</a>.</p><p><a href="https://xprismai.com/frameisle">FrameIsle at XPrismAI</a> · <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a></p></footer></body></html>`;
}

export function publicPagesPlugin(): Plugin {
    let root = "";
    let promotionEntry = "";
    return {
        name: "frameisle-public-pages",
        configResolved(config) {
            root = config.root;
        },
        buildStart() {
            promotionEntry = this.emitFile({ type: "chunk", id: resolve(root, "src/promotion.ts"), name: "promotion" });
        },
        generateBundle() {
            const script = "/" + this.getFileName(promotionEntry);
            for (const page of publicPages) this.emitFile({ type: "asset", fileName: page.file, source: renderPublicPage(page, script) });
            this.emitFile({
                type: "asset",
                fileName: "sitemap.xml",
                source: `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${publicPages.map((page) => `<url><loc>${origin}${page.path}</loc><lastmod>${lastmod}</lastmod></url>`).join("")}</urlset>`,
            });
        },
    };
}
