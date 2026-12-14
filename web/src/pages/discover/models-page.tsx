import { useState } from "react";
import { GatewayReliabilitySummary } from "@/components/gateway-reliability";
import { CopyOutlined } from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { getModelCatalog, getGuestModelCatalog, type PublicChannelModel } from "@/services/api/logical-models";
import { useUserStore } from "@/stores/use-user-store";
import { useLocaleStore } from "@/stores/use-locale-store";
import { catalogGroups, isRecommended, catalogModelDescription, catalogModelPrices, recommendedModels } from "./catalog";
import "./discover.css";

export default function ModelsPage() {
    const zh = useLocaleStore((s) => s.locale === "zh-CN");
    const userId = useUserStore((s) => s.user?.id);
    const [capability, setCapability] = useState("all");
    const [search, setSearch] = useState("");
    const [expanded, setExpanded] = useState(false);
    const [recommendationsExpanded, setRecommendationsExpanded] = useState(false);
    const catalog = useQuery({ queryKey: ["model-marketplace", userId || "guest"], queryFn: userId ? getModelCatalog : getGuestModelCatalog, refetchInterval: 30_000 });
    const groups = catalogGroups(catalog.data?.channels || [], capability, search);
    const recommended = recommendedModels(groups);
    const labels: Record<string, string> = zh ? { all: "全部", video: "视频", image: "图片", text: "文本", audio: "音频" } : { all: "All", video: "Video", image: "Images", text: "Text", audio: "Audio" };
    return (
        <main className="discover-page">
            <header>
                <h1>{zh ? "模型广场" : "Model marketplace"}</h1>
                <p>
                    {userId
                        ? zh
                            ? "在线模型与当前账号价格。推荐分类及分类内的具体推荐模型优先。"
                            : "Live models and account pricing. Recommended families and individual models appear first."
                        : zh
                          ? "无需登录即可查看公开模型与默认组价格。登录后的账号价格可能不同，最终以提交前报价为准。"
                          : "Browse public models and default-group prices without signing in. Account prices may differ; confirm the quote before generating."}
                </p>
                <p>
                    {zh
                        ? "API 的 model / MCP 的 request.model 可传卡片上的产品模型标识；同类型、账号可见的启用模型重名时，请传 API ID。"
                        : "Pass the card’s product identifier as API model / MCP request.model. If enabled models of the same type visible to your account share it, use the API ID."}
                </p>
                <Link to="/docs">{zh ? "API 与 MCP 文档" : "API & MCP documentation"}</Link>
            </header>
            <nav className="discover-filters" aria-label={zh ? "模型类型" : "Model types"}>
                {Object.entries(labels).map(([key, label]) => (
                    <button key={key} type="button" aria-pressed={key === capability} onClick={() => setCapability(key)}>
                        {label}
                    </button>
                ))}
            </nav>
            <div className="discover-search">
                <input aria-label={zh ? "搜索模型" : "Search models"} placeholder={zh ? "搜索分类、具体模型名称或 API ID" : "Search family, model name or API ID"} value={search} onChange={(e) => setSearch(e.target.value)} />
                <button type="button" onClick={() => setExpanded(!expanded)}>
                    {expanded ? (zh ? "全部折叠" : "Collapse all") : zh ? "全部展开" : "Expand all"}
                </button>
            </div>
            <p>
                {groups.length} {zh ? "分类" : "families"} · {groups.reduce((n, g) => n + g.models.length, 0)} {zh ? "模型" : "models"}
            </p>
            {catalog.isPending && <p role="status">{zh ? "加载中…" : "Loading…"}</p>}
            {catalog.isError && (
                <p role="alert">
                    {zh ? "目录读取失败" : "Could not load catalog"}{" "}
                    <button type="button" onClick={() => void catalog.refetch()}>
                        {zh ? "重试" : "Retry"}
                    </button>
                </p>
            )}
            {!catalog.isPending && !catalog.isError && groups.length === 0 && <p>{zh ? "暂无匹配的在线模型" : "No matching online models"}</p>}
            {recommended.length > 0 && (
                <section aria-label={zh ? "推荐模型" : "Recommended models"} className="discover-recommendations">
                    <h2>{zh ? "推荐模型" : "Recommended models"}</h2>
                    {recommended.length > 2 && (
                        <button type="button" aria-expanded={recommendationsExpanded} aria-controls="recommended-model-list" onClick={() => setRecommendationsExpanded(!recommendationsExpanded)}>
                            {recommendationsExpanded ? (zh ? "收起推荐" : "Show fewer") : zh ? `展开全部 ${recommended.length} 个推荐模型` : `Show all ${recommended.length} recommended models`}
                        </button>
                    )}
                    <div className="discover-card-grid" id="recommended-model-list">
                        {(recommendationsExpanded ? recommended : recommended.slice(0, 2)).map((model) => (
                            <ModelCard key={model.id} model={model} zh={zh} />
                        ))}
                    </div>
                </section>
            )}
            <h2>{zh ? "全部分类" : "All families"}</h2>
            <div className="discover-model-grid">
                {groups.map((group) => (
                    <details key={`${group.capability}:${group.name}:${expanded}`} open={expanded} className="discover-model-group">
                        <summary>
                            <strong>{group.name}</strong>
                            <span>
                                {labels[group.capability]} · {group.models.length}
                                {group.models.some(isRecommended) ? (zh ? " · 含推荐模型" : " · Recommended") : ""}
                            </span>
                            <code>{group.models[0].modelKey}</code>
                        </summary>
                        <div className="discover-card-grid">
                            {group.models.map((model) => (
                                <ModelCard key={model.id} model={model} zh={zh} />
                            ))}
                        </div>
                    </details>
                ))}
            </div>
        </main>
    );
}

function ModelCard({ model, zh }: { model: PublicChannelModel; zh: boolean }) {
    const [copyStatus, setCopyStatus] = useState("");
    return (
        <article className="discover-model-card">
            <header>
                <h3>
                    {model.modelKey}
                    <button
                        type="button"
                        className="discover-copy-model"
                        aria-label={zh ? `复制产品模型标识 ${model.modelKey}` : `Copy product model identifier ${model.modelKey}`}
                        title={zh ? "复制产品模型标识" : "Copy product model identifier"}
                        onClick={async () => {
                            try {
                                await navigator.clipboard.writeText(model.modelKey);
                                setCopyStatus(zh ? "已复制" : "Copied");
                            } catch {
                                setCopyStatus(zh ? "复制失败，请手动选择产品模型标识复制" : "Copy failed. Select and copy the product identifier manually.");
                            }
                        }}
                    >
                        <CopyOutlined />
                    </button>
                </h3>
                {isRecommended(model) && <span className="discover-recommended">{zh ? "推荐" : "Recommended"}</span>}
            </header>
            {copyStatus && <p role="status">{copyStatus}</p>}
            <p>{model.displayName}</p>
            <p>
                {zh ? "本站成功率（逐次调用）" : "Platform success rate (per request)"}:{" "}
                {model.availability?.dataState === "ready" && model.availability.rate24h != null ? `${(model.availability.rate24h * 100).toFixed(1)}%` : zh ? "样本不足" : "Insufficient samples"}
            </p>
            <GatewayReliabilitySummary value={model.gatewayReliability} zh={zh} />
            <p>
                API ID: <code>{model.id}</code>
            </p>
            {model.priceTiers.length > 0 && (
                <section className="discover-pricing" aria-label={zh ? "本站价格" : "Platform pricing"}>
                    <h4>{zh ? "本站价格（积分）" : "Platform pricing (credits)"}</h4>
                    {model.priceTiers.map((tier, index) => (
                        <div key={index} className="discover-price-tier">
                            <span className="discover-billing-mode">
                                {tier.billingMode === "per_second"
                                    ? zh
                                        ? "按生成秒数计费"
                                        : "Per generated second"
                                    : tier.billingMode === "token"
                                      ? zh
                                          ? "按 Token 用量计费"
                                          : "Per token usage"
                                      : tier.billingMode === "image_usage"
                                        ? zh
                                            ? "按图片用量计费"
                                            : "Per image usage"
                                        : zh
                                          ? "按次计费"
                                          : "Per request"}
                            </span>
                            <p className="discover-price-value">{catalogModelPrices({ ...model, priceTiers: [tier] })[0]}</p>
                        </div>
                    ))}
                    <p className="discover-price-note">{zh ? "按所选规格匹配价格档，最终以系统报价为准。" : "The selected parameters determine the price tier; the final quote is authoritative."}</p>
                </section>
            )}
            <ul>
                {catalogModelDescription(model).map((part, index) => (
                    <li key={index}>{part}</li>
                ))}
            </ul>
        </article>
    );
}
