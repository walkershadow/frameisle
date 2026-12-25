// Approved comparison snapshot; live catalog prices remain server-rendered separately.
export const comparisonDate = "2026-12-25";
export const creditNotice = `<aside class="credit-conversion"><strong>100 credits ≈ US$1</strong><span>Standard reference rate: 1 credit ≈ $0.01. Pack discounts, promotional credits and account-specific prices may change your effective cost.</span></aside>`;

export const comparisons = [
    { name: "Seedance 2.0 Fast", seconds: 10, credits: 50, route: "wb-seedance-2-fast", higgsfieldCredits: 25, fal: 2.4 },
    { name: "Seedance 2.0 Fast", seconds: 15, credits: 80, route: "seedance2.0-fast-count-ml-1", higgsfieldCredits: 38, fal: 3.6 },
    { name: "Seedance 2.6", seconds: 30, credits: 280, route: "seedance2.6-count-wb-1", higgsfieldCredits: 210, fal: null },
];

const dollars = (value: number) => `$${(Math.round((value + Number.EPSILON) * 100) / 100).toFixed(2)}`;
export const savings = (price: number, reference: number) => (100 * (1 - price / reference)).toFixed(1);

export function comparisonSection() {
    const cards = comparisons
        .map((entry) => {
            const ours = entry.credits / 100;
            const higgsfield = (39 * entry.higgsfieldCredits) / 1000;
            const maximum = Math.max(higgsfield, entry.fal ?? 0, ours);
            const row = (label: string, amount: number, own = false) =>
                `<div class="comparison-row${own ? " comparison-own" : ""}"><div class="comparison-label"><span>${label}</span><strong>${dollars(amount)}</strong></div><div class="comparison-track" aria-hidden="true"><span style="width:${((amount / maximum) * 100).toFixed(2)}%"></span></div></div>`;
            return `<article class="comparison-card"><p class="eyebrow">720p · ${entry.seconds} seconds · per video</p><h3>${entry.name}</h3><p class="comparison-price">${dollars(ours)}<span>${entry.credits} credits / request</span></p><p class="comparison-saving">${entry.fal ? `Save approximately ${savings(ours, entry.fal)}% vs fal.ai` : `Save approximately ${savings(ours, higgsfield)}% vs Higgsfield`}</p>${row("FrameIsle", ours, true)}${row("Higgsfield monthly¹", higgsfield)}${entry.fal ? row("fal.ai estimate²", entry.fal) : ""}<p class="comparison-detail">${savings(ours, higgsfield)}% less than the selected Higgsfield monthly plan. Effective FrameIsle cost: $${(ours / entry.seconds).toFixed(4)} per output second; billed per request.</p><details><summary>Compared route and calculation</summary><p>FrameIsle: <code>${entry.route}</code>. Higgsfield: ${entry.higgsfieldCredits} credits × $39 / 1,000.${entry.fal ? ` fal.ai: ${entry.seconds} seconds × displayed $0.24/second.` : ""}</p></details></article>`;
        })
        .join("");
    return `<section class="price-comparison" aria-labelledby="comparison-title"><p class="eyebrow">MORE VIDEO FOR YOUR BUDGET</p><h2 id="comparison-title">10 seconds. Just $0.50.</h2><p class="lead">Save approximately 79% on the compared Seedance 2.0 Fast option vs fal.ai. Generate 30 seconds with Seedance 2.6 for $2.80.</p><div class="comparison-grid">${cards}</div><div class="comparison-method"><p>Comparison snapshot: <time datetime="${comparisonDate}">${comparisonDate}</time>. FrameIsle uses the lowest eligible per-request route for each stated specification, at 100 credits ≈ US$1. These examples cover text or supported image inputs without reference video, and do not establish identical quality or features. Bars start at zero and share a scale within each card.</p><p>¹ Selected Higgsfield monthly plan: $39 / 1,000 credits, using 25 / 38 / 210 credits for the respective examples. Plan and usage figures supplied for this comparison; they may differ from current regional offers. This allocates subscription cost across included credits, not a standalone cash purchase. No annual-plan or promotional discounts are included. <a href="https://higgsfield.ai/pricing">Check Higgsfield pricing</a>.</p><p>² Estimates use <a href="https://fal.ai/pricing">fal.ai’s displayed 720p rate of $0.24/second</a>. Public rates are rounded, so checkout quotes may differ. Savings use unrounded calculated totals. Current FrameIsle prices are listed below; confirm the final quote before generating.</p></div></section>`;
}

export const pricingFaq = [
    {
        question: "How much is one FrameIsle credit worth?",
        answer: "At the standard reference rate, 100 credits equal approximately US$1, so one credit is approximately $0.01. Pack discounts, promotional credits and account-specific pricing can affect your effective cost.",
    },
    {
        question: "How much can I save on Seedance 2.0 Fast?",
        answer: "In the dated comparison above, a 720p, 10-second video costs 50 FrameIsle credits (approximately $0.50), versus approximately $2.40 at fal.ai’s displayed $0.24/second rate: about 79% less. The 15-second FrameIsle option uses a different route and costs 80 credits (approximately $0.80). Rates and availability can change.",
    },
    {
        question: "How does Seedance 2.6 compare with Higgsfield monthly pricing?",
        answer: "The selected $39-per-1,000-credit monthly plan and 210-credit usage figure give an allocated cost of $8.19 for a 720p, 30-second video. The compared FrameIsle route costs 280 credits (approximately $2.80), about 66% less. This compares the stated plan and specifications, not all subscriptions or promotions.",
    },
    {
        question: "What does an effective per-second price mean?",
        answer: "It is the total request price divided by the selected output duration. A $2.80, 30-second video averages about $0.0933 per output second. The route still charges per request, and shorter videos may be cheaper on a per-second route.",
    },
    {
        question: "Are the starting prices updated automatically?",
        answer: "The model catalog and detailed price tables retrieve current public default-group prices when the page loads. Refresh to see changes. Comparison cards are dated snapshots. Your signed-in account and final submission quote may differ.",
    },
    {
        question: "Can I use a REST API instead of MCP?",
        answer: "Yes. FrameIsle supports REST APIs for video, image and text generation using a platform API key. API docs cover authentication, model identifiers, request examples and recovery. MCP docs describe the separate agent integration.",
    },
];

export const faqSection = () =>
    `<section class="pricing-faq" aria-labelledby="faq-title"><h2 id="faq-title">Pricing questions, answered.</h2>${pricingFaq.map((item) => `<details><summary>${item.question}</summary><p>${item.answer}</p></details>`).join("")}<p><a href="/docs/api">Read API docs</a> · <a href="/docs/mcp">Read MCP docs</a></p></section>`;
