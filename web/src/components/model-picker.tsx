import { currentLocale, translate as translateStudio } from "@/i18n";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { Check, ChevronDown, Coins } from "lucide-react";
import { Popover } from "antd";
import { usePopoverAnchorAlign } from "@/hooks/use-popover-anchor-align";

import { imageQualityLabel } from "@/lib/image-quality";
import { canvasThemes, type CanvasTheme } from "@/lib/canvas-theme";
import { modelCapabilityConfigFor } from "@/lib/model-capabilities";
import { formatPriceRange, modelQuoteDescription, modelQuoteRequest, normalizeTierResolution, priceTierSummaryLabel, priceTiersForCurrentSelection, tokenPriceRuleDescription } from "@/lib/model-pricing";
import { compatibleModelInGroup, configuredModelDisplayName, modelCompatibilityError, resolveCompatibleModel, type ModelRequirements } from "@/lib/model-selection";
import { filterPickerGroups, groupModelsForPicker, modelGroupSubtitle, isDirectSystemModel, modelChannelLabel, type ModelPickerGroup } from "@/lib/model-picker-groups";
import { cn } from "@/lib/utils";
import { modelDisplayName, modelIcon, modelOptionName, resolveModelChannel, selectableModelsByCapability, type AiConfig, type ModelCapability } from "@/stores/use-config-store";
import { useActiveTheme } from "@/stores/canvas/use-canvas-theme-store";
import { useUserStore } from "@/stores/use-user-store";
import { useModelCatalogStore } from "@/stores/use-model-catalog-store";
import { ModelLogo } from "@/components/model-logo";
import { ModelTags } from "@/components/model-tags";
import { GatewayReliabilitySummary } from "@/components/gateway-reliability";
import { useLocaleStore } from "@/stores/use-locale-store";
import { referenceCapabilityTag } from "@/lib/model-tags";
import { modelConfigDescription } from "@/lib/model-config-description";
import { quoteModel, type LogicalModelQuote, type PublicChannelModelAvailability } from "@/services/api/logical-models";

type ModelPickerProps = {
    config: AiConfig;
    value?: string;
    onChange: (model: string) => void;
    capability?: ModelCapability;
    className?: string;
    popoverClassName?: string;
    fullWidth?: boolean;
    placeholder?: string;
    onMissingConfig?: () => void;
    showSelectedPrice?: boolean;
    showOptionPrices?: boolean;
    variant?: "default" | "creation";
    requirements?: ModelRequirements;
    showConfiguredModelName?: boolean;
    modelFilter?: (model: string) => boolean;
    /** 独立编辑或预览配置不读取当前会话的系统目录状态。 */
    catalogSource?: "session" | "provided";
    /** 调用方额外的不可选原因（例如短剧只能用平台模型）；返回非空串时选项置灰并显示原因。 */
    modelDisabledReason?: (model: string) => string;
    /** 窄宽度时渐进收纳触发器文案（全量→只留分组名→只留图标），由容器查询实现；仅画布 Agent 输入框启用。 */
    adaptiveTrigger?: boolean;
};

export function ModelPicker({
    config,
    value,
    onChange,
    capability,
    className,
    popoverClassName,
    fullWidth = false,
    placeholder = translateStudio("studioCopy.s1afed6a81a25"),
    onMissingConfig,
    showSelectedPrice = true,
    showOptionPrices = showSelectedPrice,
    variant = "creation",
    requirements,
    showConfiguredModelName = false,
    modelFilter,
    catalogSource = "session",
    modelDisabledReason,
    adaptiveTrigger = false,
}: ModelPickerProps) {
    const creditsEnabled = useUserStore((state) => state.features.creditsEnabled);
    const userId = useUserStore((state) => state.user?.id);
    const catalogStatus = useModelCatalogStore((state) => state.status);
    const pickerId = useId();
    // 双保险：即使 store merge 写出非法 theme，这里也兜底到 dark，避免 "reading 'node'" 崩溃
    const rawTheme = useActiveTheme();
    const theme = (canvasThemes[rawTheme as keyof typeof canvasThemes] ?? canvasThemes.dark) as CanvasTheme;
    const [open, setOpen] = useState(false);
    const popoverRef = usePopoverAnchorAlign(open);
    const [availableHeight, setAvailableHeight] = useState(0);
    const [browseKey, setBrowseKey] = useState<string | null>(null);
    const [query, setQuery] = useState("");
    const [searchKey, setSearchKey] = useState<string | null>();
    const menuRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    // 画布编辑器里的弹窗要和节点面板同色；其余入口跟随工作台浮层表面。
    const [inSpatialWorkspace, setInSpatialWorkspace] = useState(false);
    useLayoutEffect(() => {
        setInSpatialWorkspace(Boolean(triggerRef.current?.closest(".app-spatial-workspace")));
    }, []);
    const options = useMemo(() => Array.from(new Set(selectableModelsByCapability(config, capability).filter((model) => Boolean(model) && (!modelFilter || modelFilter(model))))), [capability, config, modelFilter]);
    const usesSystemCatalog = catalogSource === "session" && (!config.channels.length || config.channels.some((channel) => channel.scope === "system"));
    const catalogRelevant = usesSystemCatalog && (!options.length || options.some((model) => resolveModelChannel(config, model).scope === "system"));
    useEffect(() => {
        if (!open || !catalogRelevant || !userId) return;
        const refresh = () => {
            if (useModelCatalogStore.getState().status !== "ready") return;
            void import("@/lib/user-session").then(({ refreshSystemChannels }) => refreshSystemChannels()).catch(() => {});
        };
        refresh();
        const timer = window.setInterval(refresh, 30_000);
        return () => window.clearInterval(timer);
    }, [open, catalogRelevant, userId]);
    const catalogPending = catalogRelevant && Boolean(userId) && catalogStatus !== "ready";
    const catalogMessage =
        catalogStatus === "loading"
            ? translateStudio("studioCopy.s28dbf18ded56")
            : catalogStatus === "error"
              ? options.length
                  ? translateStudio("studioCopy.sa37ea20abbed")
                  : translateStudio("studioCopy.s1d7ca64dc08b")
              : translateStudio("studioCopy.s0e18a73241f5");
    const retryCatalog = () => {
        // 按需加载，避免静态模型展示也初始化整个用户会话模块。
        void import("@/lib/user-session").then(({ refreshSystemChannels }) => refreshSystemChannels()).catch(() => {});
    };
    const zh = useLocaleStore((s) => s.locale === "zh-CN");
    const optionGroups = useMemo(() => groupModelsForPicker(config, options, zh), [config, options, zh]);
    const searching = open && Boolean(query.trim());
    const visibleGroups = useMemo(() => (searching ? filterPickerGroups(optionGroups, query) : optionGroups), [optionGroups, query, searching]);
    // 搜索默认展开首个匹配分组，手动返回目录时保留 null，清空后恢复浏览位置。
    const matchedKey = searchKey === null ? null : ((visibleGroups.find((group) => group.key === searchKey) ?? visibleGroups[0])?.key ?? null);
    const activeGroupKey = searching ? matchedKey : browseKey;
    const setActiveGroupKey = searching ? setSearchKey : setBrowseKey;
    const searchLabel = zh ? "搜索模型名称或渠道" : "Search models or channels";
    const storedCurrent = value?.trim() || "";
    // 参数档位会在选中模型后由调用方归一到其能力配置，不能因为旧模型留下的参数而禁止切换。
    const selectionRequirements = requirements ? { ...requirements, videoSeconds: undefined, imageSize: undefined, options: undefined } : undefined;
    const resolvedCurrent = isDirectSystemModel(config, storedCurrent) ? storedCurrent : resolveCompatibleModel(config, storedCurrent, selectionRequirements) || storedCurrent;
    // 旧画布可能保存过已下架或前端历史内置模型；它们不能重新进入当前可选目录。
    const current = options.includes(resolvedCurrent) ? resolvedCurrent : "";
    const currentPrice = modelMenuPrice(config, current, capability, false, requirements);
    const quoteRequest = useMemo(() => modelQuoteRequest(config, current, capability, requirements), [capability, config, current, requirements]);
    const [routeQuote, setRouteQuote] = useState<LogicalModelQuote | undefined>();
    const creationVariant = variant === "creation";
    const currentChannel = current ? resolveModelChannel(config, current) : undefined;
    const isCurrentCustomChannel = Boolean(current && currentChannel && currentChannel.scope !== "system");
    // 触发器文案拆两段：primary 是模型显示名，secondary 是「· 渠道标签 /（渠道名）」。
    // 仅 adaptiveTrigger 入口使用（其余入口仍走原来的 pickerModelDisplayName/pickerModelOptionLabel 整串）。
    // 收纳本身由 canvas-cloud-agent.css 的容器查询完成，与同排「自动/技能/默认」控件同一套写法。
    const currentLabelParts = adaptiveTrigger && current ? triggerLabelParts(config, current, creationVariant, showConfiguredModelName) : null;

    useLayoutEffect(() => {
        if (!open) return;
        const updateAvailableHeight = () => {
            const { top, bottom } = triggerRef.current!.getBoundingClientRect();
            setAvailableHeight(Math.max(top, window.innerHeight - bottom));
        };
        updateAvailableHeight();
        window.addEventListener("resize", updateAvailableHeight);
        window.addEventListener("scroll", updateAvailableHeight, true);
        return () => {
            window.removeEventListener("resize", updateAvailableHeight);
            window.removeEventListener("scroll", updateAvailableHeight, true);
        };
    }, [open]);

    useEffect(() => {
        if (!userId || !showSelectedPrice || !creditsEnabled || !quoteRequest) {
            setRouteQuote(undefined);
            return;
        }
        const controller = new AbortController();
        setRouteQuote(undefined);
        quoteModel(quoteRequest, controller.signal)
            .then((payload) => setRouteQuote(payload.quote))
            .catch(() => {
                if (!controller.signal.aborted) setRouteQuote(undefined);
            });
        return () => controller.abort();
    }, [creditsEnabled, quoteRequest, showSelectedPrice, userId]);

    useEffect(() => {
        const closeOtherPicker = (event: Event) => {
            if ((event as CustomEvent<string>).detail !== pickerId) setOpen(false);
        };
        window.addEventListener("model-picker-open", closeOtherPicker);
        return () => window.removeEventListener("model-picker-open", closeOtherPicker);
    }, [pickerId]);

    useEffect(() => {
        if (!open) return;
        // 画布拖拽从 pointerdown 开始，须在捕获阶段关闭 Portal 菜单，避免菜单与触发器分离。
        const closeOnOutsidePointer = (event: PointerEvent) => {
            const target = event.target;
            if (!(target instanceof Node)) return;
            if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
            setOpen(false);
        };
        window.addEventListener("pointerdown", closeOnOutsidePointer, true);
        return () => window.removeEventListener("pointerdown", closeOnOutsidePointer, true);
    }, [open]);

    const setPickerOpen = (nextOpen: boolean) => {
        if (nextOpen && !options.length && !catalogPending) onMissingConfig?.();
        if (nextOpen) window.dispatchEvent(new CustomEvent("model-picker-open", { detail: pickerId }));
        if (nextOpen) {
            setQuery("");
            setActiveGroupKey(optionGroups.find((group) => group.models.some((item) => item.models.includes(current)))?.key ?? null);
        }
        setOpen(nextOpen);
    };
    const focusMenuOption = (last = false) => {
        window.requestAnimationFrame(() => {
            const buttons = menuRef.current?.querySelectorAll<HTMLButtonElement>("[data-model-picker-item]:not(:disabled)");
            const target = last ? buttons?.item((buttons?.length || 1) - 1) : buttons?.item(0);
            focusPickerOption(target);
        });
    };
    const handleTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        event.preventDefault();
        setPickerOpen(true);
        focusMenuOption(event.key === "ArrowUp");
    };
    const handleMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        if (event.target instanceof Element && event.target.matches("input")) {
            event.stopPropagation();
            if (event.nativeEvent.isComposing || !["Escape", "ArrowDown", "ArrowUp"].includes(event.key)) return;
        }
        if (event.key === "Escape") {
            event.preventDefault();
            setOpen(false);
            triggerRef.current?.focus({ preventScroll: true });
            return;
        }
        if (event.key === "ArrowLeft" && activeGroupKey !== null) {
            event.preventDefault();
            setActiveGroupKey(null);
            focusMenuOption();
            return;
        }
        if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
        const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("[data-model-picker-item]:not(:disabled)"));
        if (!buttons.length) return;
        event.preventDefault();
        const activeIndex = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const nextIndex = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : event.key === "ArrowUp" ? Math.max(0, activeIndex - 1) : Math.min(buttons.length - 1, activeIndex + 1);
        focusPickerOption(buttons[nextIndex]);
    };
    const content = (
        <div
            ref={menuRef}
            data-canvas-no-zoom
            className={cn("canvas-model-picker-menu creation-model-picker-menu max-w-[calc(100vw-24px)]", activeGroupKey === null ? "is-brand-list" : "is-model-list")}
            style={{ "--canvas-model-picker-available-height": `${availableHeight}px` } as CSSProperties}
            role="listbox"
            aria-label={placeholder}
            onKeyDown={handleMenuKeyDown}
            onMouseDown={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
        >
            {options.length > 0 && (
                <input
                    type="search"
                    className="canvas-model-picker-search"
                    placeholder={searchLabel}
                    aria-label={searchLabel}
                    value={query}
                    onChange={(event) => {
                        setQuery(event.target.value);
                        setSearchKey(undefined);
                    }}
                />
            )}
            {options.length > 0 && catalogPending ? (
                <div className="canvas-model-picker-status" role="status">
                    <span>{catalogMessage}</span>
                    {catalogStatus !== "loading" ? (
                        <button type="button" onClick={retryCatalog}>
                            {translateStudio("studioCopy.s7bdd5ce1e298")}
                        </button>
                    ) : null}
                </div>
            ) : null}
            {searching && !visibleGroups.length ? (
                <div className="canvas-model-picker-empty" role="status">
                    {zh ? "未找到匹配的模型" : "No matching models"}
                </div>
            ) : visibleGroups.length ? (
                activeGroupKey === null ? (
                    <div className="canvas-model-picker-brands" aria-label={translateStudio("studioCopy.sfb364c9ae62a")}>
                        {visibleGroups.map((group) => {
                            const groupCurrent = group.models.find((item) => item.models.includes(current));
                            return (
                                <button
                                    key={group.key}
                                    type="button"
                                    data-model-picker-item
                                    className={cn("canvas-model-picker-brand", groupCurrent && "is-active")}
                                    aria-pressed={Boolean(groupCurrent)}
                                    onClick={() => {
                                        setActiveGroupKey(group.key);
                                        focusMenuOption();
                                    }}
                                >
                                    <span className="canvas-model-picker-brand-icon">
                                        <ModelLogo icon={group.icon} size={22} />
                                    </span>
                                    <span className="canvas-model-picker-brand-copy">
                                        <span className="flex items-center gap-2 min-w-0">
                                            <strong className="truncate">{group.label}</strong>
                                            {group.scope === "personal" ? (
                                                <span className="shrink-0 rounded px-2 py-0.5 text-[var(--fs-label)] font-medium leading-none bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/25">
                                                    {translateStudio("studioCopy.se00e80751f7a")}
                                                </span>
                                            ) : null}
                                        </span>
                                        <small className="canvas-model-picker-brand-meta">
                                            <span className="canvas-model-picker-brand-subtext">{modelGroupSubtitle(group, zh)}</span>
                                            <ModelRecentHealthTrack availability={groupAvailability(config, group)} />
                                        </small>
                                    </span>
                                    <ChevronDown className="canvas-model-picker-brand-arrow" aria-hidden="true" />
                                </button>
                            );
                        })}
                    </div>
                ) : (
                    <div className="canvas-model-picker-two-pane">
                        <button
                            type="button"
                            className="canvas-model-picker-back"
                            onClick={() => {
                                setActiveGroupKey(null);
                                focusMenuOption();
                            }}
                        >
                            {translateStudio("giftCredits.backToFamilies")}
                        </button>
                        <div className="canvas-model-picker-brand-rail" aria-label={translateStudio("studioCopy.sbb6f60cf2eed")}>
                            {visibleGroups.map((group) => {
                                return (
                                    <button key={group.key} type="button" className={cn("canvas-model-picker-brand", activeGroupKey === group.key && "is-active")} aria-pressed={activeGroupKey === group.key} onClick={() => setActiveGroupKey(group.key)}>
                                        <span className="canvas-model-picker-brand-icon">
                                            <ModelLogo icon={group.icon} size={22} />
                                        </span>
                                        <span className="canvas-model-picker-brand-copy">
                                            <span className="flex items-center gap-2 min-w-0">
                                                <strong className="truncate">{group.label}</strong>
                                                {group.scope === "personal" ? (
                                                    <span className="shrink-0 rounded px-2 py-0.5 text-[var(--fs-label)] font-medium leading-none bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/25">
                                                        {translateStudio("studioCopy.se00e80751f7a")}
                                                    </span>
                                                ) : null}
                                            </span>
                                            <small className="canvas-model-picker-brand-meta">
                                                <span className="canvas-model-picker-brand-subtext">{modelGroupSubtitle(group, zh)}</span>
                                                <ModelRecentHealthTrack availability={groupAvailability(config, group)} />
                                            </small>
                                        </span>
                                        <ChevronDown className="canvas-model-picker-brand-arrow" aria-hidden="true" />
                                    </button>
                                );
                            })}
                        </div>
                        {visibleGroups
                            .filter((group) => group.key === activeGroupKey)
                            .map((group) => (
                                <section key={group.key} className="canvas-model-picker-group canvas-model-picker-model-pane min-w-0">
                                    <div className="grid min-w-0 gap-1">
                                        {group.models.map((modelGroup) => {
                                            const selected = modelGroup.models.includes(current);
                                            const usable = modelDisabledReason ? modelGroup.models.filter((item) => !modelDisabledReason(item)) : modelGroup.models;
                                            const model = usable.length ? compatibleModelInGroup(config, usable, selectionRequirements, selected ? current : undefined) : undefined;
                                            const displayModel = model || (selected ? current : modelGroup.models[0]);
                                            const disabledReason = model
                                                ? ""
                                                : usable.length
                                                  ? modelCompatibilityError(config, usable[0], selectionRequirements) || translateStudio("studioCopy.s12c4b4374f01")
                                                  : modelDisabledReason?.(modelGroup.models[0]) || translateStudio("studioCopy.sdd420a8df2a8");
                                            return (
                                                <button
                                                    key={modelGroup.key}
                                                    type="button"
                                                    data-model-picker-item
                                                    role="option"
                                                    aria-selected={selected}
                                                    aria-disabled={Boolean(disabledReason)}
                                                    disabled={Boolean(disabledReason)}
                                                    className="canvas-model-picker-option disabled:cursor-not-allowed disabled:opacity-45"
                                                    style={{ background: selected ? theme.toolbar.activeBg : "transparent", color: theme.node.text }}
                                                    onClick={() => {
                                                        if (!model) return;
                                                        onChange(model);
                                                        setOpen(false);
                                                        window.requestAnimationFrame(() => triggerRef.current?.focus());
                                                    }}
                                                >
                                                    <ModelLabel
                                                        config={config}
                                                        model={displayModel}
                                                        capability={capability}
                                                        theme={theme}
                                                        creationVariant
                                                        showConfiguredModelName={showConfiguredModelName}
                                                        label={group.kind === "product" ? modelGroup.label : undefined}
                                                        requirements={requirements}
                                                        showPrice={showOptionPrices && creditsEnabled}
                                                        disabledReason={disabledReason}
                                                        showDescription
                                                    />
                                                    <span className="canvas-model-picker-option-check ml-1 shrink-0" aria-hidden="true">
                                                        {selected ? <Check className="size-full" style={{ color: theme.node.activeStroke }} /> : null}
                                                    </span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                </section>
                            ))}
                    </div>
                )
            ) : (
                <div className="canvas-model-picker-empty" style={{ color: theme.node.muted }}>
                    <span role={catalogPending ? "status" : undefined}>{catalogPending ? catalogMessage : emptyModelLabel(config, capability)}</span>
                    {catalogPending && catalogStatus !== "loading" ? (
                        <button type="button" className="canvas-model-picker-recovery" onClick={retryCatalog}>
                            {translateStudio("studioCopy.s7bdd5ce1e298")}
                        </button>
                    ) : null}
                </div>
            )}
        </div>
    );

    return (
        <div className={cn(fullWidth ? "w-full min-w-0" : "w-fit max-w-full")} onMouseDown={(event) => event.stopPropagation()} onPointerDown={(event) => event.stopPropagation()}>
            <Popover
                ref={popoverRef}
                open={open}
                onOpenChange={setPickerOpen}
                trigger="click"
                placement="bottomLeft"
                align={{ overflow: { adjustY: true, shiftX: true } }}
                arrow={false}
                motion={{ motionName: "" }}
                content={content}
                classNames={{
                    root: cn("canvas-model-picker-popover", "creation-model-picker-popover", popoverClassName),
                    container: cn("canvas-composer-popover-surface", "creation-model-picker-surface"),
                    content: "canvas-composer-popover-content",
                }}
                // 弹窗与发起它的输入框同一表面：画布入口取节点面板色，工作台入口回退到 --user-surface-raised（model-picker.css）。
                styles={{
                    container: (!inSpatialWorkspace
                        ? {}
                        : {
                              "--model-picker-surface": theme.node.panel,
                              "--model-picker-ink": theme.node.text,
                              "--model-picker-edge": theme.toolbar.border,
                          }) as CSSProperties,
                }}
            >
                <button
                    ref={triggerRef}
                    type="button"
                    className={cn("canvas-composer-model-picker", fullWidth ? "w-full" : "min-w-36 max-w-full", className)}
                    aria-haspopup="listbox"
                    aria-expanded={open}
                    aria-label={placeholder}
                    title={current ? pickerModelOptionLabel(config, current, showConfiguredModelName) : placeholder}
                    onKeyDown={handleTriggerKeyDown}
                >
                    <span className="canvas-model-picker-label flex min-w-0 items-center gap-2">
                        <span className="canvas-model-picker-trigger-icon">
                            <ModelIcon config={config} model={current} />
                        </span>
                        <span className="canvas-model-picker-trigger-text min-w-0 flex-1 truncate">
                            {current ? (
                                adaptiveTrigger && currentLabelParts ? (
                                    <>
                                        <span className="canvas-model-picker-trigger-primary">{currentLabelParts.primary}</span>
                                        {currentLabelParts.secondary ? <span className="canvas-model-picker-trigger-secondary">{` · ${currentLabelParts.secondary}`}</span> : null}
                                    </>
                                ) : creationVariant ? (
                                    pickerModelDisplayName(config, current, showConfiguredModelName)
                                ) : (
                                    pickerModelOptionLabel(config, current, showConfiguredModelName)
                                )
                            ) : (
                                placeholder
                            )}
                        </span>
                        {isCurrentCustomChannel ? (
                            <span className="shrink-0 rounded px-2 py-0.5 text-[var(--fs-label)] font-medium leading-none bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/25">{translateStudio("studioCopy.s15dec507959e")}</span>
                        ) : null}
                        {showSelectedPrice && creditsEnabled ? <ModelPrice price={currentPrice} quote={routeQuote} compact /> : null}
                    </span>
                    <ChevronDown className={cn("canvas-model-picker-chevron", open && "is-open")} aria-hidden="true" />
                </button>
            </Popover>
        </div>
    );
}

function focusPickerOption(target: HTMLButtonElement | null | undefined) {
    if (!target) return;
    target.focus({ preventScroll: true });
    // Only reveal the focused row inside its pane; scrolling portal ancestors moves the page.
    const pane = target.closest<HTMLElement>(".canvas-model-picker-model-pane, .canvas-model-picker-menu");
    if (!pane) return;
    const row = target.getBoundingClientRect();
    const top = pane.getBoundingClientRect().top + pane.clientTop;
    const bottom = top + pane.clientHeight;
    const delta = row.top < top ? row.top - top : row.bottom > bottom ? row.bottom - bottom : 0;
    if (delta) pane.scrollTop += delta;
}

function emptyModelLabel(config: AiConfig, capability?: ModelCapability) {
    const label =
        capability === "image"
            ? translateStudio("studioCopy.s79f2577b0e0a")
            : capability === "video"
              ? translateStudio("studioCopy.sc20f7618d330")
              : capability === "text"
                ? translateStudio("studioCopy.sdd81861811e5")
                : capability === "audio"
                  ? translateStudio("studioCopy.s296c632ec857")
                  : "";
    if (capability && config.models.length) return translateStudio("studioCopy.s6f1a5fc22058", { p0: label });
    return config.models.length ? translateStudio("studioCopy.s3b4fbeb78078", { p0: label }) : translateStudio("studioCopy.sc6a845ecc0d0");
}

export function ModelLabel({
    config,
    model,
    capability,
    theme,
    creationVariant,
    showConfiguredModelName,
    label,
    requirements,
    showPrice,
    disabledReason,
    showDescription,
}: {
    config: AiConfig;
    model: string;
    capability?: ModelCapability;
    theme: (typeof canvasThemes)[keyof typeof canvasThemes];
    creationVariant: boolean;
    showConfiguredModelName: boolean;
    label?: string;
    requirements?: ModelRequirements;
    showPrice: boolean;
    disabledReason?: string;
    showDescription: boolean;
}) {
    const meta = modelMenuMeta(model, capability);
    const zh = useLocaleStore((s) => s.locale === "zh-CN");
    const channel = resolveModelChannel(config, model);
    const logicalCost = channel.modelCosts?.find((item) => item.model === modelOptionName(model));
    const videoProfile = capability === "video" ? modelCapabilityConfigFor(config, model).video : undefined;
    // 文本模型同样标出能识别几张图、几个视频；未开启识图 / 视频识别时上限为 0，不出标签。
    const textReferences = capability === "text" ? modelCapabilityConfigFor(config, model).text?.references : undefined;
    const capabilityTag = referenceCapabilityTag(videoProfile?.references ?? textReferences);
    const modelTags = capabilityTag ? [capabilityTag, ...(logicalCost?.tags || [])] : logicalCost?.tags;
    const capabilitySummary = disabledReason || modelConfigDescription(config, model, capability);
    return (
        <span className="flex w-full min-w-0 items-center gap-2 overflow-hidden py-0">
            <span className="canvas-model-picker-option-logo grid size-6 shrink-0 place-items-center">
                <ModelIcon config={config} model={model} />
            </span>
            <span className="min-w-0 flex-1 overflow-hidden">
                <span className="canvas-model-picker-option-heading">
                    <span className="canvas-model-picker-option-title flex min-w-0 items-center gap-2 overflow-hidden">
                        <span className="canvas-model-picker-option-name text-[var(--fs-label)] font-medium leading-none truncate !flex-initial max-w-full" title={label || pickerModelDisplayName(config, model, showConfiguredModelName)}>
                            {label || pickerModelDisplayName(config, model, showConfiguredModelName)}
                        </span>
                        {channel.scope !== "system" ? (
                            <span className="shrink-0 rounded px-2 py-0.5 text-[var(--fs-label)] font-medium leading-none bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/25">{translateStudio("studioCopy.s15dec507959e")}</span>
                        ) : null}
                        {showPrice ? (
                            <span className="canvas-model-picker-option-price">
                                {/* 候选模型展示自身价目；当前参数的精确报价只在选中后的触发器显示。 */}
                                <ModelPrice price={modelMenuPrice(config, model, capability, true, requirements)} />
                            </span>
                        ) : null}
                    </span>
                    <span title="FrameIsle · 本站逐次调用统计">
                        {channel.scope === "system" ? <span className="text-[var(--fs-label)]">{zh ? "本站 " : "Platform "}</span> : null}
                        <ModelAvailabilityBadge availability={modelAvailability(config, model)} available={logicalCost?.available ?? true} showAvailability={channel.scope === "system"} />
                    </span>
                </span>
                <span title={capabilitySummary} className={cn("canvas-model-picker-description mt-1 block", showDescription && "is-visible")} style={{ color: theme.node.muted }}>
                    {capabilitySummary}
                </span>
                <ModelTags tags={modelTags} />
                <GatewayReliabilitySummary value={logicalCost?.gatewayReliability} zh={zh} />
            </span>
            {!creationVariant && meta.time ? (
                <span className="shrink-0 rounded-full px-2 py-0.5 text-[var(--fs-tiny)] tabular-nums" style={{ background: theme.toolbar.itemHover, color: theme.node.muted }}>
                    {meta.time}
                </span>
            ) : null}
        </span>
    );
}

type ModelMenuPrice = { kind: "tiers"; label: string; compactLabel: string; title: string } | { kind: "estimate"; label?: string; title?: string } | { kind: "fixed"; value: number; unit: string };

function modelMenuPrice(config: AiConfig, model: string, capability?: ModelCapability, summary = false, requirements?: ModelRequirements): ModelMenuPrice | null | undefined {
    if (!model) return undefined;
    const channel = resolveModelChannel(config, model);
    const cost = channel.modelCosts?.find((item) => item.model === modelOptionName(model));
    if (!cost) return channel.scope === "system" ? null : undefined;
    if (cost.pricePolicy === "channel") {
        const tiers = cost.logicalPriceTiers || [];
        if (!tiers.length) return null;
        const matched = summary ? tiers : priceTiersForCurrentSelection(tiers, capability, config, requirements);
        if (!summary && !matched.length) return { kind: "tiers", label: translateStudio("studioCopy.s4d63f30a1252"), compactLabel: translateStudio("studioCopy.s4d63f30a1252"), title: translateStudio("studioCopy.sfac2b7a26524") };
        return channelTierPriceSummary(matched.length ? matched : tiers, tiers, capability);
    }
    if (cost.billingMode === "token") {
        const rate = cost.outputTokenPriceMicrocredits;
        return capability === "video" && typeof rate === "number" && Number.isFinite(rate) && rate >= 0
            ? { kind: "estimate", label: formatPriceRange([rate / 1_000_000], "/M Token"), title: translateStudio("studioCopy.sd4ab01401e53", { p0: formatPriceRange([rate / 1_000_000], translateStudio("studioCopy.s5410ba047e13")) }) }
            : { kind: "estimate" };
    }
    return {
        kind: "fixed",
        value: cost.unitPriceMicrocredits / 1_000_000,
        unit: currentLocale() === "en-US" ? (cost.billingMode === "per_second" ? "s" : "request") : cost.billingMode === "per_second" ? translateStudio("studioCopy.s9dcdc2b289b9") : translateStudio("studioCopy.s172fb7e67b9b"),
    };
}

function pickerModelDisplayName(config: AiConfig, model: string, showConfiguredModelName: boolean) {
    const name = showConfiguredModelName ? configuredModelDisplayName(config, model) : modelDisplayName(config, model);
    return isDirectSystemModel(config, model) ? `${name} · ${modelChannelLabel(config, model)}` : name;
}

function pickerModelOptionLabel(config: AiConfig, model: string, showConfiguredModelName: boolean) {
    const displayName = showConfiguredModelName ? configuredModelDisplayName(config, model) : modelDisplayName(config, model);
    const channel = resolveModelChannel(config, model);
    return channel.scope === "system" ? pickerModelDisplayName(config, model, showConfiguredModelName) : `${displayName}（${channel.name}）`;
}

// 触发器文案两段拆分，与 pickerModelDisplayName / pickerModelOptionLabel 一一对应（default 变体
// 直连系统模型也要带「· 渠道标签」，渠道模型带「（渠道名）」），仅把次要段拆进独立 span。
// 展示名与模型名相同（未设置展示名）时省去第二段，避免「x · x」重复。
function triggerLabelParts(config: AiConfig, model: string, creationVariant: boolean, showConfiguredModelName: boolean): { primary: string; secondary: string } {
    const displayName = showConfiguredModelName ? configuredModelDisplayName(config, model) : modelDisplayName(config, model);
    let secondary = "";
    if (isDirectSystemModel(config, model)) {
        secondary = modelChannelLabel(config, model);
    } else if (!creationVariant) {
        const channel = resolveModelChannel(config, model);
        if (channel.scope !== "system") secondary = `（${channel.name}）`;
    }
    return { primary: displayName, secondary: secondary && secondary !== displayName ? secondary : "" };
}

function channelTierPriceSummary(
    visibleTiers: NonNullable<NonNullable<AiConfig["channels"][number]["modelCosts"]>[number]["logicalPriceTiers"]>,
    allTiers: NonNullable<NonNullable<AiConfig["channels"][number]["modelCosts"]>[number]["logicalPriceTiers"]>,
    capability?: ModelCapability,
): Extract<ModelMenuPrice, { kind: "tiers" }> {
    const english = currentLocale() === "en-US";
    const label = priceTierSummaryLabel(visibleTiers, capability, true, english);
    const ruleNotes = allTiers.flatMap((tier) => tier.tokenPriceRules || []).map(tokenPriceRuleDescription);
    return {
        kind: "tiers",
        label,
        compactLabel: label,
        title: translateStudio("studioCopy.s707aaaf31c10", {
            p0: allTiers.map((tier) => `${tierSpecificationLabel(tier)} ${priceTierSummaryLabel([tier], capability, false, english)}`).join("；"),
            p1: allTiers.some((tier) => tier.billingMode === "token") ? (capability === "video" ? translateStudio("studioCopy.s313bdf428da5") : translateStudio("studioCopy.s4f9190be84a2")) : "",
            p2: ruleNotes.length ? translateStudio("studioCopy.s76ec7d3e014f", { p0: ruleNotes.join("；") }) : "",
        }),
    };
}

function tierResolutionLabel(value: string) {
    const normalized = normalizeTierResolution(value);
    return normalized === "*" ? translateStudio("studioCopy.sc0a6a2e374f7") : normalized.toUpperCase();
}

function tierDurationLabel(seconds: number) {
    return seconds > 0 ? translateStudio("studioCopy.s6b820b047c58", { p0: seconds }) : translateStudio("studioCopy.sab19b19a4491");
}

function tierSpecificationLabel(tier: NonNullable<NonNullable<AiConfig["channels"][number]["modelCosts"]>[number]["logicalPriceTiers"]>[number]) {
    const selector = tier.selector || {};
    const operationLabels: Record<string, string> = {
        text_to_image: translateStudio("studioCopy.s34485225b5da"),
        image_to_image: translateStudio("studioCopy.s085a60559506"),
        text_to_video: translateStudio("studioCopy.s0ea604fc4a26"),
        image_to_video: translateStudio("studioCopy.s840231c9f408"),
        video_to_video: translateStudio("studioCopy.s81321b09adc9"),
    };
    const operation = selector.operation && selector.operation !== "*" ? operationLabels[selector.operation] || selector.operation : "";
    const details = [
        operation,
        selector.quality && selector.quality !== "*" ? imageQualityLabel(selector.quality) : "",
        selector.resolution && selector.resolution !== "*" ? imageQualityLabel(selector.resolution) : "",
        selector.size && selector.size !== "*" ? selector.size : "",
        tier.resolution !== "*" ? tierResolutionLabel(tier.resolution) : "",
        tier.videoSeconds ? tierDurationLabel(tier.videoSeconds) : "",
        selector.imageCount && selector.imageCount !== "*" ? translateStudio("studioCopy.s6e1c028386aa", { p0: selector.imageCount }) : "",
        selector.videoGenerateAudio === "true" ? translateStudio("studioCopy.s0f1c3b5b8a4b") : selector.videoGenerateAudio === "false" ? translateStudio("studioCopy.sdc7cd93d6a03") : "",
    ].filter(Boolean);
    return details.length ? details.join(" / ") : translateStudio("studioCopy.sbbd14ce282e0");
}

function ModelPrice({ price, quote, compact = false }: { price: ModelMenuPrice | null | undefined; quote?: LogicalModelQuote; compact?: boolean }) {
    if (quote) {
        const amount = (quote.amountMicrocredits / 1_000_000).toLocaleString("zh-CN", { maximumFractionDigits: 6 });
        const label = quote.estimated ? translateStudio("studioCopy.s99e08834ab37", { p0: amount }) : `${amount}`;
        return (
            <span className="model-picker-price inline-flex shrink-0 items-center gap-1 text-[var(--fs-tiny)] font-semibold tabular-nums" aria-label={modelQuoteDescription(quote)}>
                <Coins className="model-picker-price-icon" aria-hidden="true" />
                {compact ? label : translateStudio("studioCopy.s0a6a955d1273", { p0: label })}
            </span>
        );
    }
    if (price === undefined) return null;
    if (price === null) return compact ? null : <span className="shrink-0 text-[var(--fs-tiny)] text-foreground/40">{translateStudio("studioCopy.s80a57e03f071")}</span>;
    if (price.kind === "tiers") {
        return (
            <span className="model-picker-price inline-flex shrink-0 items-center gap-1 text-[var(--fs-tiny)] font-semibold tabular-nums" title={price.title} aria-label={price.title}>
                <Coins className="model-picker-price-icon" aria-hidden="true" />
                {compact ? price.compactLabel : price.label}
            </span>
        );
    }
    if (price.kind === "estimate") {
        return (
            <span className="model-picker-price inline-flex shrink-0 items-center text-[var(--fs-tiny)] font-semibold" title={price.title} aria-label={price.title}>
                <Coins className="model-picker-price-icon" aria-hidden="true" />
                {price.label || translateStudio("studioCopy.se3031634ea1b")}
            </span>
        );
    }
    return (
        <span className="model-picker-price inline-flex shrink-0 items-center gap-1 text-[var(--fs-tiny)] font-semibold tabular-nums">
            <Coins className="model-picker-price-icon" aria-hidden="true" />
            {price.value.toLocaleString("zh-CN", { maximumFractionDigits: compact ? 3 : 6 })}
            {compact ? "/" : currentLocale() === "en-US" ? " credits/" : translateStudio("studioCopy.s495e0d2a57d0")}
            {price.unit}
        </span>
    );
}

function modelAvailability(config: AiConfig, model: string): PublicChannelModelAvailability | undefined {
    if (!model) return undefined;
    const channel = resolveModelChannel(config, model);
    return channel.modelCosts?.find((item) => item.model === modelOptionName(model))?.availability;
}

function groupAvailability(config: AiConfig, group: ModelPickerGroup): PublicChannelModelAvailability | undefined {
    for (const mg of group.models) {
        for (const m of mg.models) {
            const avail = modelAvailability(config, m);
            if (avail) return avail;
        }
    }
    return undefined;
}

export function ModelRecentHealthTrack({ availability, inPopover = false }: { availability?: PublicChannelModelAvailability; inPopover?: boolean }) {
    const recentResults = availability?.recentResults ?? [];
    const successCount = recentResults.filter(Boolean).length;
    const failCount = recentResults.filter((item) => item === false).length;
    const hasRuns = recentResults.length > 0;
    const title = hasRuns ? translateStudio("studioCopy.s9dfc67221365", { p0: recentResults.length, p1: successCount, p2: failCount }) : translateStudio("studioCopy.sd384ff68911b");

    return (
        <span className={cn("model-picker-availability-track", inPopover && "in-popover")} title={title} aria-label={title}>
            {Array.from({ length: 10 }).map((_, idx) => {
                const hasRun = idx < recentResults.length;
                const isSuccess = hasRun ? recentResults[idx] : null;
                const stateClass = isSuccess === true ? "is-success" : isSuccess === false ? "is-failed" : "is-empty";
                return (
                    <span
                        key={idx}
                        className={cn("model-picker-availability-pill", inPopover && "in-popover", stateClass)}
                        title={
                            inPopover
                                ? hasRun
                                    ? translateStudio("studioCopy.s557a818a0788", { p0: idx + 1, p1: isSuccess ? translateStudio("studioCopy.s053461ce86d2") : translateStudio("studioCopy.s28384d7afd2e") })
                                    : translateStudio("studioCopy.scc6237689e40", { p0: idx + 1 })
                                : undefined
                        }
                    />
                );
            })}
        </span>
    );
}

function ModelAvailabilityBadge({ availability, available, showAvailability }: { availability?: PublicChannelModelAvailability; available: boolean; showAvailability: boolean }) {
    const [open, setOpen] = useState(false);
    const popoverRef = usePopoverAnchorAlign(open);
    if (!showAvailability) return null;
    const recentResults = availability?.recentResults ?? [];
    const successCount = recentResults.filter(Boolean).length;
    const failCount = recentResults.filter((item) => item === false).length;
    const hasRuns = recentResults.length > 0;

    const label =
        availability?.dataState === "ready" && availability.rate24h !== null
            ? `${Math.round(availability.rate24h * 100)}%`
            : availability?.dataState === "insufficient"
              ? translateStudio("studioCopy.s22e2dceb6a84")
              : translateStudio("studioCopy.s497c85690c4c");
    const trend = availability?.trend7d || [];
    const trendSamples = trend.reduce((total, item) => total + item.sampleCount, 0);
    const summary = hasRuns
        ? translateStudio("studioCopy.s6b39225f00dc", { p0: recentResults.length, p1: successCount, p2: failCount, p3: available ? translateStudio("studioCopy.s4d99c976beb8") : translateStudio("studioCopy.s460b3574e4bd") })
        : availability
          ? translateStudio("studioCopy.s9ba701e4de9c", { p0: available ? translateStudio("studioCopy.s4d99c976beb8") : translateStudio("studioCopy.s460b3574e4bd"), p1: label })
          : translateStudio("studioCopy.s0caa2c381d2c", { p0: available ? translateStudio("studioCopy.s4d99c976beb8") : translateStudio("studioCopy.s460b3574e4bd") });

    const content = availability ? (
        <div className="model-picker-availability-popover">
            <div className="model-picker-availability-popover-head">
                <strong>{translateStudio("studioCopy.s95aff4098121")}</strong>
                <span className={failCount > 0 ? "has-failures" : ""}>{hasRuns ? translateStudio("studioCopy.sb065b3fd25ab", { p0: successCount, p1: failCount }) : translateStudio("studioCopy.sa380125a40e0")}</span>
            </div>
            <div className="model-picker-availability-popover-meta">{hasRuns ? translateStudio("studioCopy.sb241262de2cf", { p0: recentResults.length }) : translateStudio("studioCopy.sded77461df2b")}</div>
            <div style={{ margin: "6px 0 8px" }}>
                <ModelRecentHealthTrack availability={availability} inPopover />
            </div>
            <div className="model-picker-availability-popover-head" style={{ marginTop: 8 }}>
                <strong>{translateStudio("studioCopy.s8274bfc1bd80")}</strong>
                <span>{label}</span>
            </div>
            <div className="model-picker-availability-popover-meta">
                {availability.sampleCount24h}
                {translateStudio("studioCopy.sf30704dbc6e8")}
                {trendSamples}
                {translateStudio("studioCopy.sf004f1d84cf9")}
            </div>
            <div className="model-picker-availability-trend" aria-label={translateStudio("studioCopy.s95682cb36cfa")}>
                {trend.map((item) => {
                    const dayLabel = item.rate === null ? translateStudio("studioCopy.s497c85690c4c") : `${Math.round(item.rate * 100)}%`;
                    return (
                        <span
                            key={item.day}
                            className={`model-picker-availability-segment is-${item.dataState}`}
                            title={translateStudio("studioCopy.sd216d8d5ece2", { p0: item.day, p1: dayLabel, p2: item.sampleCount })}
                            style={item.rate === null ? undefined : { opacity: 0.35 + item.rate * 0.65 }}
                        />
                    );
                })}
            </div>
            <div className="model-picker-availability-popover-foot">{translateStudio("studioCopy.s79f6a95da04a")}</div>
        </div>
    ) : null;
    return (
        <Popover ref={popoverRef} open={open} onOpenChange={setOpen} content={content} trigger={["hover", "focus"]} placement="topRight" arrow={false}>
            <span
                className={`model-picker-availability is-${availability?.dataState || "unavailable"}`}
                role="img"
                tabIndex={0}
                aria-label={summary}
                title={summary}
                onClick={(event) => event.stopPropagation()}
                onMouseDown={(event) => event.stopPropagation()}
                onPointerDown={(event) => event.stopPropagation()}
            >
                <ModelRecentHealthTrack availability={availability} />
                <span className="model-picker-availability-label">{hasRuns ? `${successCount}/${recentResults.length}` : label}</span>
            </span>
        </Popover>
    );
}
function modelMenuMeta(model: string, capability?: ModelCapability): { description: string; time?: string } {
    const name = modelOptionName(model).toLowerCase();
    if (capability === "image") {
        if (name.includes("nano banana") || name.includes("nanobanana") || name.includes("imagen")) return { description: translateStudio("studioCopy.s08859d0acd8e") };
        if (name.includes("nano") || name.includes("pro")) return { description: translateStudio("studioCopy.s665fb066516f") };
        if (name.includes("seedream")) return { description: translateStudio("studioCopy.sfaaedabfee4d") };
        if (name.includes("gpt") || name.includes("image")) return { description: translateStudio("studioCopy.sc474896ba0b5") };
        return { description: translateStudio("studioCopy.s70d8a72c59be") };
    }
    if (capability === "video") {
        if (name.includes("veo") || name.includes("omni flash") || name.includes("omni-flash")) return { description: translateStudio("studioCopy.s2611b83b4337"), time: "3m" };
        if (name.includes("seedance") || name.includes("sora")) return { description: translateStudio("studioCopy.s5908a1e77b73"), time: "3m" };
        return { description: translateStudio("studioCopy.sc539cc8537ac"), time: "3m" };
    }
    if (capability === "audio") return { description: translateStudio("studioCopy.s217937aaf5e7"), time: "20s" };
    if (name.includes("claude")) return { description: translateStudio("studioCopy.sfb329f82d9d6"), time: "10s" };
    if (name.includes("gemini")) return { description: translateStudio("studioCopy.s8dd38d0106f5"), time: "10s" };
    if (name.includes("deepseek")) return { description: translateStudio("studioCopy.s7b6a6c736810"), time: "10s" };
    return { description: capability === "text" ? translateStudio("studioCopy.s8d2261057ba0") : translateStudio("studioCopy.s52f79fed15ec"), time: "10s" };
}

export function ModelIcon({ config, model, icon }: { config?: AiConfig; model?: string; icon?: string }) {
    return <ModelLogo icon={icon || (config && model ? modelIcon(config, model) : "")} size={14} />;
}
