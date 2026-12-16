import { translate as translateStudio } from "@/i18n";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { App, Button, Input, Modal, Tag } from "antd";
import { AntTooltip as Tooltip } from "@/components/ui/base/tooltip/ant-tooltip";
import { CanvasAnchoredDropdown as Dropdown } from "./canvas-anchored-dropdown";
import type { MenuProps } from "antd";
import { Camera, Check, ChevronDown, ChevronRight, Ellipsis, Palette, Plus, SlidersHorizontal, Wrench } from "lucide-react";

import { canvasDockStyle } from "@/lib/canvas/canvas-aceternity-style";
import { avoidCanvasNodePanels, canvasNodePanelBounds, canvasOverlayBounds, canvasToolbarLayoutLevel, observeCanvasOverlayBounds, subscribeCanvasNodePanelBounds } from "@/lib/canvas/canvas-overlay-layout";
import { ASSET_ASSIGNABLE_CATEGORY_OPTIONS } from "@/lib/asset-category";
import { canvasThemes } from "@/lib/canvas-theme";
import { resolveNodeToolbarPlacement, resolveToolbarTools, type NodeToolbarGroup, type ToolContext, type ToolbarHandlers } from "@/lib/canvas/tool-registry";
import { subscribeCanvasGraphicsViewportPreview, subscribeCanvasNodeDragPreview } from "@/lib/canvas/canvas-live-viewport";
import { canvasNodeAssetCategory } from "@/lib/canvas/canvas-node-asset";
import type { ImageSplitParams } from "@/lib/canvas/canvas-image-data";
import { formatBytes, getDataUrlByteSize } from "@/lib/image-utils";
import { generationErrorMessage } from "@/lib/generation-error";
import { useCopyText } from "@/hooks/use-copy-text";
import { producedModelLabel } from "@/lib/canvas/produced-model";
import { nodeGenerationPrompt } from "@/lib/canvas/generation-contract";
import { useActiveTheme } from "@/stores/canvas/use-canvas-theme-store";
import { useEffectiveConfig } from "@/stores/use-config-store";
import { CanvasNodeType, type CanvasNodeData, type CanvasNodeMetadata, type CanvasWorkspaceMode, type Position, type ViewportTransform } from "@/types/canvas";
import { buildImageToolbarTools } from "./canvas-image-toolbar-tools";
import { CanvasGridSplitPicker } from "./canvas-grid-split-picker";
import { CanvasNineGridPicker } from "./canvas-nine-grid-picker";
import { CanvasToolMenuOption, CanvasToolMenuSurface } from "./canvas-tool-menu";
import { useCanvasNodeResizeMotion } from "./canvas-node-resize-motion";

type CanvasNodeToolbarProps = {
    node: CanvasNodeData | null;
    viewport: ViewportTransform;
    containerRef: RefObject<HTMLDivElement | null>;
    onKeep: (nodeId: string) => void;
    onLeave: () => void;
    onInfo: (node: CanvasNodeData) => void;
    onGallery?: (node: CanvasNodeData) => void;
    onEditText: (node: CanvasNodeData) => void;
    onDecreaseFont: (node: CanvasNodeData) => void;
    onIncreaseFont: (node: CanvasNodeData) => void;
    onToggleDialog: (node: CanvasNodeData) => void;
    onAnnotate: (node: CanvasNodeData) => void;
    onAnnotationEdit: (node: CanvasNodeData) => void;
    onTextEdit: (node: CanvasNodeData) => void;
    onGenerateImage: (node: CanvasNodeData) => void;
    onUpload: (node: CanvasNodeData) => void;
    onDownload: (node: CanvasNodeData) => void;
    onDownloadSubtitles?: (node: CanvasNodeData) => void;
    onSaveAsset: (node: CanvasNodeData) => void;
    onRegionEdit: (node: CanvasNodeData) => void;
    onRemoveBackground: (node: CanvasNodeData) => void;
    onLayerDecomposition: (node: CanvasNodeData) => void;
    onEmotion: (node: CanvasNodeData) => void;
    onPortraitTexture: (node: CanvasNodeData) => void;
    onCrop: (node: CanvasNodeData) => void;
    onCreateEditCopy?: (node: CanvasNodeData) => void;
    onRotateImage?: (node: CanvasNodeData, direction: -1 | 0 | 1) => void;
    rotatingImage?: boolean;
    onSplit: (node: CanvasNodeData, params: ImageSplitParams) => void;
    onUpscale: (node: CanvasNodeData) => void;
    onSuperResolve: (node: CanvasNodeData) => void;
    onAngle: (node: CanvasNodeData) => void;
    onLighting: (node: CanvasNodeData) => void;
    onPanorama: (node: CanvasNodeData) => void;
    onPrevis: (node: CanvasNodeData) => void;
    onViewImage: (node: CanvasNodeData) => void;
    onExtractVideoFrames: (node: CanvasNodeData) => void;
    onExtractAudioFromVideo: (node: CanvasNodeData) => void;
    onRemakeVideo?: (node: CanvasNodeData) => void;
    onTrimVideoSegments: (node: CanvasNodeData) => void;
    onEnhanceVideo?: (node: CanvasNodeData) => void;
    onDepthVideo?: (node: CanvasNodeData) => void;
    onVersions?: (node: CanvasNodeData) => void;
    onAdoptToDrama?: (node: CanvasNodeData) => void;
    onRefreshFromDrama?: (node: CanvasNodeData) => void;
    extractingVideoFrames: boolean;
    extractingAudio: boolean;
    trimmingVideo: boolean;
    onReversePrompt: (node: CanvasNodeData) => void;
    onRetry: (node: CanvasNodeData) => void;
    onToggleFreeResize: (node: CanvasNodeData) => void;
    onToggleLocked: (node: CanvasNodeData) => void;
    onDelete: (node: CanvasNodeData) => void;
    onNineGrid: (node: CanvasNodeData, toolId: number, label: string, icon: string) => void;
    workspaceMode?: CanvasWorkspaceMode;
};

type CanvasAssetCategory = NonNullable<NonNullable<CanvasNodeData["metadata"]>["assetCategory"]>;

const assetCategoryOptions: Array<{ value: CanvasAssetCategory; label: string }> = ASSET_ASSIGNABLE_CATEGORY_OPTIONS;

type ToolbarTool = {
    section?: string;
    description?: string;
    id: string;
    label: string;
    icon: ReactNode;
    onClick: () => void;
    group: NodeToolbarGroup;
    order: number;
    active?: boolean;
    danger?: boolean;
    disabled?: boolean;
};

export function CanvasNodeToolbar({
    node,
    viewport,
    containerRef,
    onKeep,
    onLeave,
    onInfo,
    onGallery,
    onEditText,
    onDecreaseFont,
    onIncreaseFont,
    onToggleDialog,
    onAnnotate,
    onAnnotationEdit,
    onTextEdit,
    onGenerateImage,
    onUpload,
    onDownload,
    onDownloadSubtitles,
    onSaveAsset,
    onRegionEdit,
    onRemoveBackground,
    onLayerDecomposition,
    onEmotion,
    onPortraitTexture,
    onCrop,
    onCreateEditCopy,
    onRotateImage,
    rotatingImage = false,
    onSplit,
    onUpscale,
    onSuperResolve,
    onAngle,
    onLighting,
    onPanorama,
    onPrevis,
    onViewImage,
    onExtractVideoFrames,
    onExtractAudioFromVideo,
    onRemakeVideo,
    onTrimVideoSegments,
    onEnhanceVideo,
    onDepthVideo,
    onVersions,
    onAdoptToDrama,
    onRefreshFromDrama,
    extractingVideoFrames,
    extractingAudio,
    trimmingVideo,
    onReversePrompt,
    onRetry,
    onToggleFreeResize,
    onToggleLocked,
    onDelete,
    onNineGrid,
    workspaceMode = "professional",
}: CanvasNodeToolbarProps) {
    const [openMenuId, setOpenMenuId] = useState<string | null>(null);
    const [containerWidth, setContainerWidth] = useState(1000);
    const [layoutLevel, setLayoutLevel] = useState(0);
    const measuredToolbarWidths = useRef<number[]>([0, 0, 0]);
    const [anchor, setAnchor] = useState<{ left: number; top: number } | null>(null);
    const toolbarRef = useRef<HTMLDivElement>(null);
    const { message } = App.useApp();
    const copyText = useCopyText();
    const themeName = useActiveTheme();
    const theme = canvasThemes[themeName];
    const simpleMode = workspaceMode === "simple";
    const resizeMotion = useCanvasNodeResizeMotion();

    useEffect(() => {
        setOpenMenuId(null);
    }, [node?.id]);

    useEffect(() => {
        measuredToolbarWidths.current = [0, 0, 0];
        setLayoutLevel(0);
    }, [node?.id, workspaceMode]);

    useLayoutEffect(() => {
        const container = containerRef.current;
        if (!node || !container) {
            setAnchor(null);
            return;
        }
        const element = container.querySelector<HTMLElement>(`[data-node-id="${CSS.escape(node.id)}"]`);
        if (!element) {
            setAnchor(null);
            return;
        }
        let disposed = false;
        let queued = false;
        let liveViewport = viewport;
        let liveDragOffset: Position | null = null;
        let containerRect = container.getBoundingClientRect();
        let availableBounds = canvasOverlayBounds(containerRect);
        let toolbarWidth = toolbarRef.current?.offsetWidth || 0;
        let toolbarHeight = toolbarRef.current?.offsetHeight || 44;
        const update = () => {
            // 视口预览帧已经修改了世界层 transform；直接用节点世界坐标计算，
            // 避免随后读取 getBoundingClientRect() 强制同步布局。
            const scale = Math.max(liveViewport.k, 0.05);
            const offsetX = liveDragOffset?.x || 0;
            const offsetY = liveDragOffset?.y || 0;
            const visualNode = resizeMotion?.resolveNode(node) || node;
            const nodeLeft = liveViewport.x + (visualNode.position.x + offsetX) * scale;
            const nodeTop = liveViewport.y + (visualNode.position.y + offsetY) * scale;
            const nodeWidth = visualNode.width * scale;
            const preferredLeft = nodeLeft + nodeWidth / 2;
            const halfToolbar = toolbarWidth / 2;
            const preferredAnchorLeft = Math.min(Math.max(preferredLeft, availableBounds.left + halfToolbar), Math.max(availableBounds.left + halfToolbar, availableBounds.right - halfToolbar));
            const above = nodeTop - 30;
            const preferredAnchorTop = Math.max(availableBounds.top + toolbarHeight, Math.min(above, availableBounds.bottom));
            // 面板在定位时发布矩形；这里不读取 DOM，可在实时平移和尺寸收敛后继续避让。
            const { left, top } = avoidCanvasNodePanels({ left: preferredAnchorLeft, top: preferredAnchorTop }, { width: toolbarWidth, height: toolbarHeight }, availableBounds, canvasNodePanelBounds(container));
            if (toolbarRef.current) {
                toolbarRef.current.style.transform = `translate3d(${left}px, ${top}px, 0)`;
                return;
            }
            setAnchor((current) => (current?.left === left && current.top === top ? current : { left, top }));
        };
        const scheduleUpdate = (nextViewport?: ViewportTransform) => {
            if (nextViewport) liveViewport = nextViewport;
            if (queued || disposed) return;
            queued = true;
            queueMicrotask(() => {
                queued = false;
                if (!disposed) update();
            });
        };
        const measure = () => {
            containerRect = container.getBoundingClientRect();
            toolbarWidth = toolbarRef.current?.offsetWidth || 0;
            toolbarHeight = toolbarRef.current?.offsetHeight || 44;
            const availableWidth = Math.max(0, availableBounds.right - availableBounds.left);
            const dock = toolbarRef.current?.firstElementChild as HTMLElement | null;
            if (dock) {
                measuredToolbarWidths.current[layoutLevel] = dock.scrollWidth;
                setLayoutLevel(canvasToolbarLayoutLevel(availableWidth, measuredToolbarWidths.current, layoutLevel));
            }
            setContainerWidth(availableWidth);
            scheduleUpdate();
        };
        measure();
        const resizeObserver = new ResizeObserver(measure);
        resizeObserver.observe(element);
        resizeObserver.observe(container);
        if (toolbarRef.current) resizeObserver.observe(toolbarRef.current);
        const stopBounds = observeCanvasOverlayBounds(container, (bounds) => {
            availableBounds = bounds;
            measure();
        });
        const unsubscribePanels = subscribeCanvasNodePanelBounds(container, () => scheduleUpdate());
        const unsubscribeViewport = subscribeCanvasGraphicsViewportPreview(container, scheduleUpdate);
        const unsubscribeResize = resizeMotion?.subscribeNode(node.id, () => scheduleUpdate());
        const unsubscribeDrag = subscribeCanvasNodeDragPreview(container, (preview) => {
            liveDragOffset = preview?.nodeIds.has(node.id) ? { x: preview.x, y: preview.y } : null;
            scheduleUpdate();
        });
        window.addEventListener("resize", measure);
        return () => {
            disposed = true;
            resizeObserver.disconnect();
            stopBounds();
            unsubscribePanels();
            unsubscribeViewport();
            unsubscribeResize?.();
            unsubscribeDrag();
            window.removeEventListener("resize", measure);
        };
    }, [anchor === null, containerRef, layoutLevel, node, resizeMotion, viewport.k, viewport.x, viewport.y]);

    if (!node || !anchor) return null;

    const isImage = node.type === CanvasNodeType.Image;
    const isVideo = node.type === CanvasNodeType.Video;
    const isAudio = node.type === CanvasNodeType.Audio;
    const hasImage = isImage && Boolean(node.metadata?.content);
    const copyImagePrompt = (target: CanvasNodeData) => {
        const prompt = nodeGenerationPrompt(target).trim();
        if (!prompt) {
            message.warning(translateStudio("studioCopy.s24bfcfccb9d7"));
            return;
        }
        copyText(prompt, translateStudio("studioCopy.s07ccffa34aa4"));
    };
    const imageTools = buildImageToolbarTools(node, {
        onUpload,
        onToggleFreeResize,
        onAnnotate,
        onAnnotationEdit,
        onTextEdit,
        onRegionEdit,
        onRemoveBackground,
        onLayerDecomposition,
        onEmotion,
        onPortraitTexture,
        onCrop,
        onUpscale,
        onSuperResolve,
        onAngle,
        onLighting,
        onPanorama,
        onPrevis,
        onViewImage,
        onCopyPrompt: copyImagePrompt,
        onReversePrompt,
    });

    // 构建 ToolContext——供注册表解析工具
    const nodeHoverHandlers = {
        onNodeInfo: onInfo,
        onNodeDelete: onDelete,
        onNodeRetry: onRetry,
        onNodeEditText: onEditText,
        onNodeDecreaseFont: onDecreaseFont,
        onNodeIncreaseFont: onIncreaseFont,
        onNodeToggleDialog: onToggleDialog,
        onNodeAnnotate: onAnnotate,
        onNodeGenerateImage: onGenerateImage,
        onNodeUpload: onUpload,
        onNodeDownload: onDownload,
        onNodeSaveAsset: onSaveAsset,
        onNodeRegionEdit: onRegionEdit,
        onNodeRemoveBackground: onRemoveBackground,
        onNodeEmotion: onEmotion,
        onNodePortraitTexture: onPortraitTexture,
        onNodeCrop: onCrop,
        onNodeCreateEditCopy: onCreateEditCopy,
        onNodeRotateImage: onRotateImage,
        onNodeSplit: (target) => onSplit(target, { rows: 2, columns: 2 }),
        onNodeUpscale: onUpscale,
        onNodeSuperResolve: onSuperResolve,
        onNodeAngle: onAngle,
        onNodeViewImage: onViewImage,
        onNodeExtractVideoFrames: onExtractVideoFrames,
        onNodeExtractAudioFromVideo: onExtractAudioFromVideo,
        onNodeRemakeVideo: onRemakeVideo,
        onNodeTrimVideoSegments: onTrimVideoSegments,
        onNodeEnhanceVideo: onEnhanceVideo,
        onNodeDepthVideo: onDepthVideo,
        onNodeReversePrompt: onReversePrompt,
        onNodeToggleFreeResize: onToggleFreeResize,
        onNodeDownloadSubtitles: onDownloadSubtitles,
        onNodeVersions: onVersions,
        onNodeToggleLocked: onToggleLocked,
        onNodeCopyPrompt: copyImagePrompt,
        onNodeAdoptToDrama: onAdoptToDrama,
        onNodeRefreshFromDrama: onRefreshFromDrama,
    } as Partial<ToolbarHandlers> as ToolbarHandlers;

    const nodeHoverCtx: ToolContext = {
        selectedCount: 0,
        selectedNodeTypes: new Set(),
        selectedVideoCount: 0,
        canvasTool: "move",
        workspaceMode: workspaceMode || "professional",
        isProjectLinked: false,
        canUndo: false,
        canRedo: false,
        node,
        nodeMetadata: node.metadata,
        extractingVideoFrames,
        extractingAudio,
        trimmingVideo,
        rotatingImage,
        mergingVideos: false,
        addPanelOpen: false,
        appearancePanelOpen: false,
        settingsPanelOpen: false,
        handlers: nodeHoverHandlers,
    };

    // 注册表统一提供动作合同、适用性和节点 Dock 层级。
    const registryTools = resolveToolbarTools("node-hover", nodeHoverCtx, null);
    const registryToolbarTools: ToolbarTool[] = registryTools.map((tool) => {
        const placement = resolveNodeToolbarPlacement(tool, nodeHoverCtx);
        return {
            id: tool.id,
            label: tool.displayLabel ? (typeof tool.displayLabel === "function" ? tool.displayLabel(nodeHoverCtx) : tool.displayLabel) : typeof tool.label === "function" ? tool.label(nodeHoverCtx) : tool.label,
            icon: typeof tool.icon === "function" ? tool.icon(nodeHoverCtx) : tool.icon,
            group: placement.group,
            order: placement.order,
            section: tool.nodeToolbar?.section,
            description: tool.nodeToolbar?.description,
            active: tool.active?.(nodeHoverCtx),
            danger: tool.danger,
            disabled: tool.disabled?.(nodeHoverCtx),
            onClick: () => tool.run(nodeHoverCtx),
        };
    });
    const allTools: ToolbarTool[] = hasImage && !simpleMode ? [...registryToolbarTools, ...imageTools] : registryToolbarTools;
    if (isImage && onGallery && !node.metadata?.locked) allTools.push({ id: "gallery", group: "primary", label: translateStudio("gallery.addReference"), icon: <Camera />, order: 12, onClick: () => onGallery(node) });
    const compact = layoutLevel >= 1;
    const narrow = layoutLevel >= 2;
    const inGroup = (group: NodeToolbarGroup) => allTools.filter((tool) => tool.group === group).sort(compareToolbarTools);
    const primary = inGroup("primary");
    const primaryTools = narrow ? primary.filter((tool, index) => index === 0 || tool.id === "rotateClockwise" || tool.id === "rotateCounterclockwise" || tool.id === "remakeVideo" || tool.id === "trimRegenerate") : primary;
    const adjustTools = compact ? [] : inGroup("adjust");
    const cameraTools = compact ? [] : inGroup("camera");
    const showImagePresets = hasImage && !simpleMode;
    const processTools = compact ? [...inGroup("adjust"), ...inGroup("camera"), ...inGroup("process")] : inGroup("process");
    const workspaceTools = narrow ? [] : inGroup("workspace");
    const utilityTools = narrow ? [] : inGroup("utility");
    const moreTools = [...(narrow ? [...primary.filter((tool) => !primaryTools.includes(tool)), ...inGroup("workspace"), ...inGroup("utility")] : []), ...inGroup("more")];
    const processMenuLabel = compact
        ? translateStudio("studioCopy.s5ca6730d4415")
        : isVideo
          ? translateStudio("studioCopy.sd2442cb204fa")
          : isImage
            ? translateStudio("studioCopy.s3c27a4183966")
            : isAudio
              ? translateStudio("studioCopy.s8e13cd2fc482")
              : translateStudio("studioCopy.s17592381e378");
    const handleMenuOpenChange = (menuId: string, open: boolean) => {
        setOpenMenuId((current) => (open ? menuId : current === menuId ? null : current));
        if (open) onKeep(node.id);
        else if (!toolbarRef.current?.contains(document.activeElement)) onLeave();
    };
    const dockStyle = canvasDockStyle(theme, theme.node.text);

    return (
        <div
            ref={toolbarRef}
            data-popover-anchor-container
            className="canvas-node-toolbar absolute z-[var(--z-node-toolbar)] -translate-x-1/2 -translate-y-full"
            style={{ left: 0, top: 0, transform: `translate3d(${anchor.left}px, ${anchor.top}px, 0)`, width: "max-content", maxWidth: containerWidth, color: theme.node.text }}
            onMouseEnter={() => onKeep(node.id)}
            onMouseLeave={() => {
                if (!openMenuId) onLeave();
            }}
            onMouseDown={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            data-canvas-no-zoom
            onKeyDown={(event) => event.stopPropagation()}
            onFocus={() => onKeep(node.id)}
            onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget) && !openMenuId) onLeave();
            }}
        >
            <div
                role="toolbar"
                aria-label={translateStudio("studioCopy.s208520488c53")}
                className="canvas-node-toolbar-dock flex h-11 max-w-full items-center gap-0.5 overflow-visible rounded-[var(--dock-radius-tight)] border px-2 backdrop-blur-2xl"
                style={{ ...dockStyle, borderColor: "color-mix(in srgb, currentColor 8%, transparent)" }}
            >
                {primaryTools.map((tool) => (
                    <NodeDockToolButton key={tool.id} tool={tool} iconOnly={narrow} />
                ))}
                {/* 直接编辑类（primary）与生成/调整菜单分组，长工具条更易扫读。 */}
                {primaryTools.length > 0 && (adjustTools.length || cameraTools.length || showImagePresets || processTools.length) ? <span aria-hidden className="aceternity-dock-separator mx-1 h-5 w-px shrink-0" /> : null}
                {adjustTools.length ? (
                    <NodeDockMenuButton mediaMenu menuId="adjust" label={translateStudio("studioCopy.s74bffa0e4898")} icon={<Palette className="size-3.5" />} tools={adjustTools} openMenuId={openMenuId} onOpenChange={handleMenuOpenChange} />
                ) : null}
                {cameraTools.length ? (
                    <NodeDockMenuButton mediaMenu menuId="camera" label={translateStudio("studioCopy.sbec5dd6e9068")} icon={<Camera className="size-3.5" />} tools={cameraTools} openMenuId={openMenuId} onOpenChange={handleMenuOpenChange} />
                ) : null}
                {showImagePresets ? <CanvasNineGridPicker toolbar iconOnly={compact} open={openMenuId === "sheet"} onOpenChange={(open) => handleMenuOpenChange("sheet", open)} onSelect={(id, label, icon) => onNineGrid(node, id, label, icon)} /> : null}
                {processTools.length ? (
                    <NodeDockMenuButton
                        menuId="process"
                        mediaMenu={isImage || isVideo}
                        label={processMenuLabel}
                        icon={isVideo ? <Wrench className="size-3.5" /> : <SlidersHorizontal className="size-3.5" />}
                        tools={processTools}
                        openMenuId={openMenuId}
                        onOpenChange={handleMenuOpenChange}
                        split={hasImage && !simpleMode ? { node, onSplit } : undefined}
                    />
                ) : null}
                {workspaceTools.length ? <span aria-hidden className="aceternity-dock-separator mx-1 h-5 w-px shrink-0" /> : null}
                {workspaceTools.map((tool) => (
                    <NodeDockToolButton key={tool.id} tool={tool} />
                ))}
                {utilityTools.length || moreTools.length ? <span aria-hidden className="aceternity-dock-separator mx-1 h-5 w-px shrink-0" /> : null}
                {utilityTools.map((tool) => (
                    <NodeDockToolButton key={tool.id} tool={tool} iconOnly />
                ))}
                {moreTools.length ? (
                    <NodeDockMenuButton
                        mediaMenu={isImage || isVideo}
                        menuId="more"
                        label={translateStudio("studioCopy.s38844b135cf7")}
                        icon={<Ellipsis className="size-3.5" />}
                        tools={moreTools}
                        openMenuId={openMenuId}
                        onOpenChange={handleMenuOpenChange}
                        placement="topRight"
                        iconOnly
                    />
                ) : null}
            </div>
        </div>
    );
}

function NodeDockToolButton({ tool, iconOnly = false }: { tool: ToolbarTool; iconOnly?: boolean }) {
    return (
        // 默认 250px 宽度会把“名称：说明”折成两行，放宽到 360px 让常见说明单行显示。
        <Tooltip title={tool.description ? `${tool.label}：${tool.description}` : tool.label} styles={{ root: { maxWidth: 360 } }}>
            <button
                type="button"
                className={`aceternity-dock-command is-labeled pointer-events-auto inline-flex h-8 shrink-0 items-center justify-center gap-2 rounded-[var(--dock-item-radius)] outline-none ${iconOnly ? "w-8 px-0" : "px-2"} ${tool.active ? "is-active" : ""} ${tool.danger ? "is-danger" : ""}`}
                aria-label={tool.label}
                aria-pressed={tool.active}
                disabled={tool.disabled}
                onClick={tool.onClick}
            >
                <span className="grid size-3.5 shrink-0 place-items-center">{tool.icon}</span>
                {!iconOnly ? <span className="inline-flex h-4 items-center whitespace-nowrap text-[var(--fs-label)] font-medium leading-none">{tool.label}</span> : null}
            </button>
        </Tooltip>
    );
}

function compareToolbarTools(left: ToolbarTool, right: ToolbarTool) {
    if (left.danger !== right.danger) return left.danger ? 1 : -1;
    return left.order - right.order;
}

const firstEnabledMenuItem = '[role^="menuitem"]:not([aria-disabled="true"])';

function NodeDockMenuButton({
    menuId,
    label,
    icon,
    tools,
    openMenuId,
    onOpenChange,
    mediaMenu,
    placement = "top",
    iconOnly = false,
    split,
}: {
    menuId: string;
    label: string;
    icon: ReactNode;
    tools: ToolbarTool[];
    openMenuId: string | null;
    onOpenChange: (menuId: string, open: boolean) => void;
    mediaMenu: boolean;
    placement?: "top" | "topRight";
    iconOnly?: boolean;
    split?: { node: CanvasNodeData; onSplit: (node: CanvasNodeData, params: ImageSplitParams) => void };
}) {
    const open = openMenuId === menuId;
    const triggerRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const keyboardOpen = useRef(false);
    const [inspectedId, setInspectedId] = useState<string>();
    const [splitPanelOpen, setSplitPanelOpen] = useState(false);
    useEffect(() => {
        if (!open) {
            setSplitPanelOpen(false);
            setInspectedId(undefined);
            return;
        }
        const frame = requestAnimationFrame(() => {
            if (keyboardOpen.current) menuRef.current?.querySelector<HTMLElement>(firstEnabledMenuItem)?.focus();
            else triggerRef.current?.focus();
            keyboardOpen.current = false;
        });
        return () => cancelAnimationFrame(frame);
    }, [open]);
    useLayoutEffect(() => {
        if (!open || !splitPanelOpen) return;
        const menu = menuRef.current;
        const picker = menu?.querySelector<HTMLElement>(".canvas-grid-split-picker");
        if (!menu || !picker) return;
        let frame = 0;
        const placePicker = () => {
            frame = 0;
            const anchor = menu.getBoundingClientRect();
            const width = picker.offsetWidth;
            const height = picker.offsetHeight;
            const gap = 4;
            const inset = 12;
            const preferredLeft = anchor.right + gap + width <= window.innerWidth - inset ? anchor.right + gap : anchor.left - width - gap;
            const left = Math.max(inset, Math.min(preferredLeft, window.innerWidth - width - inset));
            const top = Math.max(inset, Math.min(anchor.top, window.innerHeight - height - inset));
            picker.style.left = `${left - anchor.left}px`;
            picker.style.top = `${top - anchor.top}px`;
        };
        const schedule = () => {
            if (!frame) frame = requestAnimationFrame(placePicker);
        };
        const resizeObserver = new ResizeObserver(schedule);
        resizeObserver.observe(menu);
        resizeObserver.observe(picker);
        const popup = menu.closest(".ant-dropdown");
        const positionObserver = new MutationObserver(schedule);
        if (popup) positionObserver.observe(popup, { attributes: true, attributeFilter: ["style"] });
        window.addEventListener("resize", schedule);
        window.addEventListener("scroll", schedule, true);
        placePicker();
        picker.querySelector("button")?.focus({ preventScroll: true });
        return () => {
            if (frame) cancelAnimationFrame(frame);
            resizeObserver.disconnect();
            positionObserver.disconnect();
            window.removeEventListener("resize", schedule);
            window.removeEventListener("scroll", schedule, true);
        };
    }, [open, splitPanelOpen]);
    const inspected = tools.find((tool) => tool.id === inspectedId) ?? tools.find((tool) => !tool.disabled) ?? tools[0];
    const sections = new Map<string, ToolbarTool[]>();
    for (const tool of tools) {
        const section = tool.danger ? translateStudio("studioCopy.scd84121acb17") : tool.section || translateStudio("studioCopy.se0782ab38fa3");
        const group = sections.get(section);
        if (group) group.push(tool);
        else sections.set(section, [tool]);
    }
    const spreadGroup = sections.size === 1 && tools.length > 1;
    const columns = spreadGroup || sections.size === 4 ? 2 : Math.min(sections.size, 3);
    const items: MenuProps["items"] = [...sections]
        .sort(([left], [right]) => Number(left === "危险操作") - Number(right === "危险操作"))
        .map(([section, entries]) => ({
            type: "group",
            key: section,
            label: section,
            children: entries.map((tool) => {
                const isSplit = Boolean(split && tool.id === "split");
                const inspect = mediaMenu ? () => setInspectedId(tool.id) : undefined;
                return {
                    key: tool.id,
                    icon: mediaMenu ? undefined : tool.icon,
                    role: tool.active === undefined ? "menuitem" : "menuitemcheckbox",
                    "aria-checked": tool.active,
                    "aria-description": tool.description,
                    "aria-haspopup": isSplit ? "dialog" : undefined,
                    "aria-expanded": isSplit ? splitPanelOpen : undefined,
                    onPointerEnter: inspect,
                    onFocus: inspect,
                    label: mediaMenu ? (
                        <CanvasToolMenuOption icon={tool.icon} label={tool.label} checked={tool.active} endIcon={isSplit ? <ChevronRight aria-hidden className="canvas-grid-split-chevron" /> : undefined} />
                    ) : (
                        <div className="canvas-node-toolbar-menu-label" title={tool.description ? `${tool.label}：${tool.description}` : tool.label}>
                            <span className="canvas-node-toolbar-menu-name">
                                {tool.label}
                                {tool.active ? <Check className="size-3.5 shrink-0" /> : null}
                            </span>
                            {tool.description ? <div className="canvas-node-toolbar-menu-description">{tool.description}</div> : null}
                        </div>
                    ),
                    disabled: tool.disabled,
                    danger: tool.danger,
                    onClick: (info) => {
                        if (isSplit) {
                            info.domEvent.preventDefault();
                            info.domEvent.stopPropagation();
                            setSplitPanelOpen((current) => !current);
                            return;
                        }
                        onOpenChange(menuId, false);
                        tool.onClick();
                    },
                };
            }),
        }));
    return (
        <Dropdown
            open={open}
            trigger={["click"]}
            placement={placement}
            autoAdjustOverflow
            // rc-trigger preserves the placement offset while shifting. Use measured
            // padding for the gap so either flipped placement stays inside the viewport.
            align={{ offset: [0, 0], overflow: { adjustX: true, adjustY: true, shiftX: true, shiftY: true } }}
            styles={{ root: { paddingBlock: 12 } }}
            onOpenChange={(nextOpen, info) => {
                if (info.source === "trigger") onOpenChange(menuId, nextOpen);
            }}
            menu={{ items, "aria-label": label }}
            autoFocus
            popupRender={(menu) => (
                <div
                    ref={menuRef}
                    className={`canvas-node-toolbar-menu${mediaMenu ? "" : " canvas-node-toolbar-menu-actions"}${split ? " canvas-node-toolbar-menu-split" : ""}`}
                    data-canvas-no-zoom
                    data-canvas-wheel-scroll
                    onPointerDown={(event) => event.stopPropagation()}
                    onMouseDown={(event) => event.stopPropagation()}
                    onWheel={(event) => event.stopPropagation()}
                    onKeyDownCapture={(event) => {
                        if (event.key === "Escape") {
                            event.preventDefault();
                            event.stopPropagation();
                            if (splitPanelOpen) {
                                setSplitPanelOpen(false);
                                menuRef.current?.querySelector<HTMLElement>('[aria-haspopup="dialog"]')?.focus({ preventScroll: true });
                                return;
                            }
                            triggerRef.current?.focus();
                            onOpenChange(menuId, false);
                        }
                    }}
                    onKeyDown={(event) => event.stopPropagation()}
                >
                    {mediaMenu ? (
                        <CanvasToolMenuSurface columns={columns} spreadGroup={spreadGroup} description={inspected.description ?? inspected.label}>
                            {menu}
                        </CanvasToolMenuSurface>
                    ) : (
                        <div className="canvas-node-toolbar-menu-stack">{menu}</div>
                    )}
                    {splitPanelOpen && split ? (
                        <CanvasGridSplitPicker
                            onPick={(params) => {
                                setSplitPanelOpen(false);
                                onOpenChange(menuId, false);
                                split.onSplit(split.node, params);
                            }}
                        />
                    ) : null}
                </div>
            )}
        >
            <button
                ref={triggerRef}
                type="button"
                className={`aceternity-dock-command is-labeled pointer-events-auto inline-flex h-8 shrink-0 items-center justify-center rounded-[var(--dock-item-radius)] outline-none ${iconOnly ? "w-8 gap-2 px-0" : "gap-1 pl-2 pr-2"}`}
                aria-label={label}
                aria-expanded={open}
                aria-haspopup="menu"
                title={label}
                onKeyDown={(event) => {
                    if (event.key === "ArrowDown") {
                        event.preventDefault();
                        if (open) menuRef.current?.querySelector<HTMLElement>(firstEnabledMenuItem)?.focus();
                        else {
                            keyboardOpen.current = true;
                            onOpenChange(menuId, true);
                        }
                    }
                    if (event.key === "Escape" && open) {
                        event.preventDefault();
                        event.stopPropagation();
                        onOpenChange(menuId, false);
                    }
                }}
            >
                <span className="grid size-3.5 shrink-0 place-items-center">{icon}</span>
                {!iconOnly ? (
                    <>
                        <span className="ml-0.5 inline-flex h-4 items-center whitespace-nowrap text-[var(--fs-label)] font-medium leading-none">{label}</span>
                        <ChevronDown className="canvas-node-toolbar-chevron size-3 shrink-0" aria-hidden />
                    </>
                ) : null}
            </button>
        </Dropdown>
    );
}

export function CanvasNodeInfoModal({
    node,
    open,
    onClose,
    onMetadataChange,
    readOnly = false,
    onUnauthorized,
}: {
    node: CanvasNodeData | null;
    open: boolean;
    onClose: () => void;
    onMetadataChange?: (nodeId: string, metadata: Partial<CanvasNodeMetadata>) => void;
    readOnly?: boolean;
    onUnauthorized?: () => void;
}) {
    const theme = canvasThemes[useActiveTheme()];
    const config = useEffectiveConfig();
    const [assetTags, setAssetTags] = useState<string[]>([]);
    const [assetTagInput, setAssetTagInput] = useState("");
    const [assetCategory, setAssetCategory] = useState<CanvasAssetCategory>("other");
    const imageBytes = node?.type === CanvasNodeType.Image && node.metadata?.content ? getDataUrlByteSize(node.metadata.content) : 0;
    const batchCount = node?.type === CanvasNodeType.Image ? node.metadata?.batchChildIds?.length || 0 : 0;
    const nodeTypeLabel =
        node?.type === CanvasNodeType.Text
            ? translateStudio("studioCopy.sdd81861811e5")
            : node?.type === CanvasNodeType.Script
              ? translateStudio("studioCopy.s4b81fe4792ec")
              : node?.type === CanvasNodeType.Skill
                ? translateStudio("studioCopy.s99aea2f9131a")
                : node?.type === CanvasNodeType.Image
                  ? translateStudio("studioCopy.sd24c10d37db0")
                  : node?.type === CanvasNodeType.Video
                    ? translateStudio("studioCopy.sc20f7618d330")
                    : node?.type === CanvasNodeType.Audio
                      ? translateStudio("studioCopy.s296c632ec857")
                      : node?.type === CanvasNodeType.Drawing
                        ? translateStudio("studioCopy.sae0faa3203a9")
                        : node?.type === CanvasNodeType.Frame
                          ? translateStudio("studioCopy.s165ef1ff9181")
                          : translateStudio("studioCopy.s6c8ceaa91eff");
    useEffect(() => {
        setAssetTags(node?.metadata?.assetTags || []);
        setAssetTagInput("");
        setAssetCategory(node ? canvasNodeAssetCategory(node) : "other");
    }, [node?.id, node?.metadata?.assetCategory, node?.metadata?.assetTags]);

    const saveAssetCategory = (category: CanvasAssetCategory) => {
        if (!node || node.type !== CanvasNodeType.Image) return;
        setAssetCategory(category);
        onMetadataChange?.(node.id, { assetCategory: category });
    };

    const saveAssetTags = (nextTags: string[]) => {
        if (!node || node.type !== CanvasNodeType.Image) return;
        const tags = Array.from(new Set(nextTags.map((item) => item.trim()).filter(Boolean)));
        setAssetTags(tags);
        onMetadataChange?.(node.id, { assetTags: tags });
    };

    const addAssetTag = () => {
        const tags = assetTagInput
            .split(/\n|,|，/)
            .map((item) => item.trim())
            .filter(Boolean);
        if (!tags.length) return;
        saveAssetTags([...assetTags, ...tags]);
        setAssetTagInput("");
    };

    const removeAssetTag = (tag: string) => {
        saveAssetTags(assetTags.filter((item) => item !== tag));
    };

    const title = (
        <div className="canvas-node-inspector-title">
            <div className="min-w-0">
                <div className="text-[var(--fs-heading-lg)] font-semibold">{translateStudio("studioCopy.s7f09c51b8909")}</div>
                {node ? <div className="canvas-node-inspector-id">{node.id}</div> : null}
            </div>
        </div>
    );

    return (
        <Modal className="workspace-modal canvas-node-info-modal" title={title} open={open && Boolean(node)} centered footer={null} onCancel={onClose} width="min(920px, calc(100vw - 32px))" styles={{ body: { paddingTop: 4 } }}>
            {node ? (
                <div className="canvas-node-inspector" style={{ color: theme.node.text }}>
                    <div className="thin-scrollbar canvas-node-inspector-scroll">
                        <section className="canvas-node-inspector-section">
                            <div className="canvas-node-inspector-section-heading">
                                <span>{translateStudio("studioCopy.s15a81b9294c7")}</span>
                                <em>{node.metadata?.status || "idle"}</em>
                            </div>
                            <div className="canvas-node-inspector-facts">
                                <InfoRow label={translateStudio("studioCopy.sba40014ff496")} value={nodeTypeLabel} />
                                <InfoRow label={translateStudio("studioCopy.s246df7d8db84")} value={`${Math.round(node.width)} x ${Math.round(node.height)}`} />
                                <InfoRow label={translateStudio("studioCopy.s1fb4d574da92")} value={`${Math.round(node.position.x)}, ${Math.round(node.position.y)}`} />
                                {batchCount > 1 ? <InfoRow label={translateStudio("studioCopy.s034c930a3b8e")} value={translateStudio("studioCopy.se763e9d694e1", { p0: batchCount })} /> : null}
                                {imageBytes ? <InfoRow label={translateStudio("studioCopy.s79352035776b")} value={formatBytes(imageBytes)} /> : null}
                            </div>
                        </section>

                        {node.type === CanvasNodeType.Image ? (
                            <section className="canvas-node-inspector-section">
                                <div className="canvas-node-inspector-section-heading">
                                    <span>{translateStudio("studioCopy.sf17e0d04c814")}</span>
                                </div>
                                <div className="canvas-node-inspector-options">
                                    {assetCategoryOptions.map((option) => {
                                        const active = assetCategory === option.value;
                                        return (
                                            <button key={option.value} type="button" disabled={readOnly} aria-pressed={active} onClick={() => saveAssetCategory(option.value)} className={active ? "is-active" : ""}>
                                                {option.label}
                                            </button>
                                        );
                                    })}
                                </div>
                                <p className="canvas-node-inspector-help">{translateStudio("studioCopy.s5604fe73db0f")}</p>
                            </section>
                        ) : null}

                        {nodeGenerationPrompt(node) ? (
                            <section className="canvas-node-inspector-section">
                                <div className="canvas-node-inspector-section-heading">
                                    <span>{translateStudio("studioCopy.s4b47dbae97ba")}</span>
                                </div>
                                <div className="canvas-node-inspector-copy canvas-node-inspector-prompt">{nodeGenerationPrompt(node)}</div>
                            </section>
                        ) : null}

                        {nodeGenerationRows(node, producedModelLabel(config, node.metadata?.producedModel)).length ? (
                            <section className="canvas-node-inspector-section">
                                <div className="canvas-node-inspector-section-heading">
                                    <span>{translateStudio("studioCopy.sd4b2dc55816a")}</span>
                                </div>
                                <div className="canvas-node-inspector-facts">
                                    {nodeGenerationRows(node, producedModelLabel(config, node.metadata?.producedModel)).map((item) => (
                                        <InfoRow key={item.label} label={item.label} value={item.value} />
                                    ))}
                                </div>
                            </section>
                        ) : null}

                        {node.type === CanvasNodeType.Skill && node.metadata?.skillSnapshot ? (
                            <section className="canvas-node-inspector-section">
                                <div className="canvas-node-inspector-section-heading">
                                    <span>{translateStudio("studioCopy.sc1b9543b77de")}</span>
                                </div>
                                <div className="canvas-node-inspector-copy">{node.metadata.skillSnapshot.template}</div>
                                {node.metadata.skillSnapshot.outputContract ? (
                                    <>
                                        <div className="canvas-node-inspector-subheading">{translateStudio("studioCopy.s9d3ddbf19b5a")}</div>
                                        <div className="canvas-node-inspector-copy">{node.metadata.skillSnapshot.outputContract}</div>
                                    </>
                                ) : null}
                            </section>
                        ) : null}

                        {node.type === CanvasNodeType.Image ? (
                            <section className="canvas-node-inspector-section">
                                <div className="canvas-node-inspector-section-heading">
                                    <div>
                                        <span>{translateStudio("studioCopy.s5fdf63fe1b2b")}</span>
                                        <p>{translateStudio("studioCopy.s43c6b3212b7d")}</p>
                                    </div>
                                    <em>
                                        {assetTags.length}
                                        {translateStudio("studioCopy.sf004f1d84cf9")}
                                    </em>
                                </div>
                                {readOnly ? (
                                    <div className="canvas-node-inspector-notice">{translateStudio("studioCopy.se79ef473e7ec")}</div>
                                ) : (
                                    <div className="canvas-node-inspector-tag-editor">
                                        <Input value={assetTagInput} placeholder={translateStudio("studioCopy.s6fce97761d79")} onChange={(event) => setAssetTagInput(event.target.value)} onPressEnter={addAssetTag} />
                                        <Button type="primary" icon={<Plus className="size-4" />} disabled={!assetTagInput.trim()} onClick={addAssetTag}>
                                            {translateStudio("studioCopy.s451755e3831f")}
                                        </Button>
                                    </div>
                                )}
                                <div className="canvas-node-inspector-tags">
                                    {assetTags.length ? (
                                        assetTags.map((tag) => (
                                            <Tag key={tag} closable={!readOnly} onClose={() => (readOnly ? onUnauthorized?.() : removeAssetTag(tag))} className="!m-0 !rounded-lg !px-2 !py-1 !text-sm">
                                                {tag}
                                            </Tag>
                                        ))
                                    ) : (
                                        <span className="canvas-node-inspector-empty-label">{readOnly ? translateStudio("studioCopy.sedff85946b15") : translateStudio("studioCopy.s07c5d98cb583")}</span>
                                    )}
                                </div>
                            </section>
                        ) : null}

                        {node.metadata?.errorDetails ? <section className="canvas-node-inspector-error">{generationErrorMessage(node.metadata.errorDetails)}</section> : null}
                    </div>
                </div>
            ) : null}
        </Modal>
    );
}

function InfoRow({ label, value }: { label: string; value: ReactNode }) {
    return (
        <div className="canvas-node-inspector-fact">
            <div>{label}</div>
            <strong>{value}</strong>
        </div>
    );
}

function nodeGenerationRows(node: CanvasNodeData, producedModelText: string) {
    const metadata = node.metadata;
    if (!metadata) return [] as Array<{ label: string; value: string }>;
    const rows: Array<{ label: string; value: string }> = [];
    const add = (label: string, value: unknown) => {
        if (value === undefined || value === null || value === "") return;
        rows.push({ label, value: String(value) });
    };
    const addTime = (label: string, value?: string) => {
        if (!value) return;
        const timestamp = Date.parse(value);
        add(label, Number.isFinite(timestamp) ? new Date(timestamp).toLocaleString() : value);
    };
    const addDuration = (value?: number) => {
        if (typeof value !== "number" || !Number.isFinite(value)) return;
        const totalSeconds = Math.max(0, Math.round(value / 1000));
        const minutes = Math.floor(totalSeconds / 60);
        const seconds = totalSeconds % 60;
        add(translateStudio("studioCopy.se77e3d58b0dc"), minutes ? translateStudio("studioCopy.sc2a52baa54ad", { p0: minutes, p1: seconds }) : translateStudio("studioCopy.s20ca30689361", { p0: seconds }));
    };

    add(translateStudio("studioCopy.sec402e02a394"), producedModelText);
    add(translateStudio("studioCopy.sa92072c78e5b"), metadata.size);
    add(translateStudio("studioCopy.sb92421822c21"), metadata.vquality || metadata.quality);
    add(translateStudio("studioCopy.s7e561b2f0972"), metadata.seconds ? translateStudio("studioCopy.s6b820b047c58", { p0: metadata.seconds }) : undefined);
    add(translateStudio("studioCopy.sf1037c591a9e"), metadata.generateAudio === undefined ? undefined : metadata.generateAudio === "true" ? translateStudio("studioCopy.s8da97ddda990") : translateStudio("studioCopy.s3fd47edce45b"));
    add(translateStudio("studioCopy.saa9f217c8186"), metadata.watermark === undefined ? undefined : metadata.watermark === "true" ? translateStudio("studioCopy.s8da97ddda990") : translateStudio("studioCopy.s3fd47edce45b"));
    if (metadata.references?.length) {
        const referenceNames = metadata.references
            .slice(0, 3)
            .map((reference) => reference.split("/").pop() || reference)
            .join("、");
        add(translateStudio("studioCopy.s97e7e4a2376d"), translateStudio("studioCopy.sfc15814fd272", { p0: metadata.references.length, p1: referenceNames ? `（${referenceNames}${metadata.references.length > 3 ? "…" : ""}）` : "" }));
    }
    addTime(translateStudio("studioCopy.s07ec86e0f1d4"), metadata.taskCreatedAt);
    addTime(translateStudio("studioCopy.s6a9906c79f26"), metadata.taskStartedAt);
    addTime(translateStudio("studioCopy.s9a62e0a4ea3a"), metadata.taskCompletedAt);
    addDuration(metadata.taskDurationMs);
    return rows;
}
