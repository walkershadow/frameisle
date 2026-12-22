import { hallLabel } from "@/components/hall-publish";
import { translate as translateStudio } from "@/i18n";
import { AnimatePresence } from "motion/react";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import {
    ArrowLeft,
    AtSign,
    Check,
    ChevronRight,
    CircleCheckBig,
    Clapperboard,
    Clipboard,
    CloudUpload,
    Copy,
    Download,
    FolderOpen,
    FolderPlus,
    History,
    Image as ImageIcon,
    Layers3,
    LayoutTemplate,
    Link2,
    Maximize2,
    PanelTop,
    Pencil,
    Plus,
    Redo2,
    Tags,
    Trash2,
    Undo2,
    Upload,
    UserRound,
} from "lucide-react";

import { CanvasCreateMenu, type CanvasCreateCommand } from "@/components/canvas/canvas-create-menu";
import { ASSET_ASSIGNABLE_CATEGORY_OPTIONS } from "@/lib/asset-category";
import { aceternityMotion } from "@/lib/aceternity-motion";
import { SpotlightSurface } from "@/components/ui/aceternity/spotlight-surface";
import { canvasThemes } from "@/lib/canvas-theme";
import { canvasNodeAssetCategory } from "@/lib/canvas/canvas-node-asset";
import { isCanvasFolderNode } from "@/lib/canvas/canvas-frame";
import { currentMediaVersion, hasMediaVersionHistory, listMediaVersions } from "@/lib/canvas/canvas-media-versions";
import { formatRelativeTime } from "@/lib/relative-time";
import { resolveAddNodeMenuCommands, type AddNodeMenuContext } from "@/lib/canvas/tool-registry";
import { useActiveTheme } from "@/stores/canvas/use-canvas-theme-store";
import { usePluginStore } from "@/stores/use-plugin-store";
import { CanvasNodeType, type CanvasFrameColor, type CanvasNodeData, type CanvasNodeTypeId, type CanvasWorkspaceMode, type ContextMenuState, type Position } from "@/types/canvas";
import "./canvas-context-menu.css";

type CanvasAssetCategory = NonNullable<NonNullable<CanvasNodeData["metadata"]>["assetCategory"]>;

const assetCategoryOptions: Array<{ value: CanvasAssetCategory; label: string }> = ASSET_ASSIGNABLE_CATEGORY_OPTIONS;

type CanvasNodeContextMenuProps = {
    menu: ContextMenuState;
    node?: CanvasNodeData | null;
    workspaceMode?: CanvasWorkspaceMode;
    isProjectLinked?: boolean;
    canUndo: boolean;
    canRedo: boolean;
    canPaste: boolean;
    selectedCount?: number;
    onClose: () => void;
    onAddNode: (type: CanvasNodeTypeId) => void;
    onAddFolder: () => void;
    onChooseStyle: () => void;
    onOpenPrevis: (position: Position) => void;
    onUpload: () => void;
    onOpenAssets: () => void;
    onOpenProjectCharacters: () => void;
    onOpenPoseLibrary?: () => void;
    onUndo: () => void;
    onRedo: () => void;
    onPaste: () => void;
    onCopyNode: () => void;
    onCreateGenerationCopy: () => void;
    onDuplicate: () => void;
    onDelete: () => void;
    onSaveAsset: () => void;
    onViewMedia: () => void;
    onOpenVersions?: () => void;
    onEditText: () => void;
    onOpenDrawing: () => void;
    onGenerateImage: () => void;
    onCopyContent: () => void;
    onCopyMediaUrl: () => void;
    onUploadToArkPrivateAsset: () => void;
    onSetAssetCategory: (category: CanvasAssetCategory) => void;
    onToggleFrame: () => void;
    onSetFrameColor: (color?: CanvasFrameColor) => void;
    onSpreadSelection?: () => void;
    onCopySelection?: () => void;
    onDeleteSelection?: () => void;
    onSendToAgent?: () => void;
    /** 选区中可下载的图片、视频、音频节点数。 */
    downloadableSelectionCount?: number;
    onPublishMedia?: () => void;
    onDownloadSelection?: () => void;
    /** 关联短剧的精修画布：把图片或视频采用到短剧。 */
    onAdoptToDrama?: () => void;
    /** 分镜脚本节点：交给短剧自动制作。 */
    onCreateDramaFromStoryboard?: () => void;
};

export function CanvasNodeContextMenu({
    menu,
    node,
    workspaceMode = "professional",
    isProjectLinked = false,
    canUndo,
    canRedo,
    canPaste,
    selectedCount = 0,
    onClose,
    onAddNode,
    onAddFolder,
    onChooseStyle,
    onOpenPrevis,
    onUpload,
    onOpenAssets,
    onOpenProjectCharacters,
    onOpenPoseLibrary,
    onUndo,
    onRedo,
    onPaste,
    onCopyNode,
    onCreateGenerationCopy,
    onDuplicate,
    onDelete,
    onSaveAsset,
    onViewMedia,
    onOpenVersions,
    onEditText,
    onOpenDrawing,
    onGenerateImage,
    onCopyContent,
    onCopyMediaUrl,
    onUploadToArkPrivateAsset,
    onSetAssetCategory,
    onToggleFrame,
    onSetFrameColor,
    onSpreadSelection,
    onCopySelection,
    onDeleteSelection,
    onSendToAgent,
    downloadableSelectionCount = 0,
    onPublishMedia,
    onDownloadSelection,
    onAdoptToDrama,
    onCreateDramaFromStoryboard,
}: CanvasNodeContextMenuProps) {
    const theme = canvasThemes[useActiveTheme()];
    const [addOpen, setAddOpen] = useState(false);
    const [categoryOpen, setCategoryOpen] = useState(false);
    const [frameColorOpen, setFrameColorOpen] = useState(false);

    useEffect(() => {
        const close = (event: PointerEvent) => {
            const target = event.target;
            if (target instanceof Element && target.closest(".ant-popover")) return;
            onClose();
        };
        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            if (categoryOpen || frameColorOpen) {
                setCategoryOpen(false);
                setFrameColorOpen(false);
            } else onClose();
        };
        window.addEventListener("pointerdown", close);
        window.addEventListener("keydown", closeOnEscape);
        return () => {
            window.removeEventListener("pointerdown", close);
            window.removeEventListener("keydown", closeOnEscape);
        };
    }, [categoryOpen, frameColorOpen, onClose]);

    useEffect(() => {
        setAddOpen(menu.type === "canvas" && Boolean(menu.createOpen));
        setCategoryOpen(false);
        setFrameColorOpen(false);
    }, [menu]);

    const runAction = (action: () => void) => {
        action();
        onClose();
    };
    const nodeContent = typeof node?.metadata?.content === "string" ? node.metadata.content : "";
    const isImage = node?.type === CanvasNodeType.Image;
    const isText = node?.type === CanvasNodeType.Text;
    const isCharacterReference = Boolean(isText && node?.metadata?.workflowKind === "character" && node.metadata.characterAssetId);
    const isDrawing = node?.type === CanvasNodeType.Drawing;
    const isVideo = node?.type === CanvasNodeType.Video;
    const isMedia = isImage || isVideo;
    const isAudio = node?.type === CanvasNodeType.Audio;
    const isFrame = node?.type === CanvasNodeType.Frame;
    const isFolder = isCanvasFolderNode(node);
    const hasNodeContent = isText ? Boolean(nodeContent.trim()) : Boolean(nodeContent);
    const canSaveAsset = Boolean(node && !isCharacterReference && (isText ? hasNodeContent : hasNodeContent && (isImage || isVideo || isAudio)));
    const canOpenPreview = Boolean(isMedia && hasNodeContent);
    const canGenerateFromText = Boolean(isText && !isCharacterReference && hasNodeContent);
    const canCopyMediaUrl = Boolean(isMedia && hasNodeContent);
    const assetCategory = node ? canvasNodeAssetCategory(node) : "other";
    const hasMultiSelection = selectedCount >= 2;
    const versionCount = listMediaVersions(node).length;
    const versionCurrent = currentMediaVersion(node);
    const canOpenVersions = Boolean(onOpenVersions && hasMediaVersionHistory(node));
    const versionDetail = canOpenVersions
        ? versionCurrent
            ? translateStudio("studioCopy.s30fd2f9610f8", { p0: versionCurrent.number, p1: formatRelativeTime(versionCurrent.createdAt) })
            : translateStudio("studioCopy.s028a9b4dd8c9")
        : translateStudio("studioCopy.s70d122757635");
    const versionMenuButton = onOpenVersions ? (
        <MenuButton icon={<History />} label={translateStudio("studioCopy.sbb58d709f19d")} badge={versionCount > 1 ? String(versionCount) : undefined} detail={versionDetail} disabled={!canOpenVersions} onClick={() => runAction(onOpenVersions)} />
    ) : null;
    const position = getContextMenuPosition(menu);
    const skippedDownloadCount = Math.max(0, selectedCount - downloadableSelectionCount);
    const downloadSelectionButton = hasMultiSelection ? (
        <MenuButton
            icon={<Download />}
            label={downloadableSelectionCount ? translateStudio("studioCopy.sbc6fba9ca38f", { p0: downloadableSelectionCount }) : translateStudio("studioCopy.s9ad240a510a4")}
            detail={!downloadableSelectionCount ? translateStudio("studioCopy.s0c7a06c81459") : skippedDownloadCount ? translateStudio("studioCopy.s5c412925f7ad", { p0: skippedDownloadCount }) : translateStudio("studioCopy.sd1b0f7aa13d8")}
            disabled={!onDownloadSelection || !downloadableSelectionCount}
            onClick={() => onDownloadSelection && runAction(onDownloadSelection)}
        />
    ) : null;

    return (
        <>
            <SpotlightSurface
                spotlightColor={theme.toolbar.itemHover}
                data-canvas-context-menu
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: aceternityMotion.duration.instant, ease: aceternityMotion.easing.enter }}
                className="canvas-context-panel aceternity-floating-panel fixed z-[var(--z-popover)] flex w-[224px] origin-top-left flex-col overflow-hidden rounded-[var(--r-lg)] border p-2 backdrop-blur-2xl backdrop-saturate-150"
                style={
                    {
                        left: position.left,
                        "--canvas-context-anchor-y": `${position.top}px`,
                        background: theme.spatial.elevated,
                        borderColor: theme.toolbar.border,
                        color: theme.node.text,
                        "--menu-hover": theme.toolbar.itemHover,
                        "--tw-ring-color": theme.node.muted,
                    } as CSSProperties
                }
                onContextMenu={(event) => event.preventDefault()}
                onPointerDown={(event) => event.stopPropagation()}
            >
                <div className="thin-scrollbar flex min-h-0 flex-col gap-1.5 overflow-y-auto overscroll-contain [&>*]:shrink-0">
                    {menu.type === "node" && isFrame && frameColorOpen ? (
                        <>
                            <MenuHeader title={translateStudio("studioCopy.sc322d876cf60")} description={node?.title} onBack={() => setFrameColorOpen(false)} />
                            <MenuSection label={translateStudio("studioCopy.s070a8016fcc3")} />
                            <div className="grid grid-cols-4 gap-2 px-2 pb-2">
                                {FRAME_COLOR_OPTIONS.map((option) => (
                                    <button
                                        key={option.value}
                                        type="button"
                                        className="grid size-8 place-items-center rounded-full border transition-transform hover:scale-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
                                        style={{ background: option.swatch, borderColor: theme.toolbar.border, color: "white", outlineColor: theme.frame.activeStroke }}
                                        aria-label={option.label}
                                        title={option.label}
                                        onClick={() => runAction(() => onSetFrameColor(option.value))}
                                    >
                                        {node?.metadata?.frame?.color === option.value ? <Check className="size-4" /> : null}
                                    </button>
                                ))}
                            </div>
                            <MenuButton icon={<PanelTop />} label={translateStudio("studioCopy.s6a0ae6668795")} onClick={() => runAction(() => onSetFrameColor(undefined))} />
                        </>
                    ) : menu.type === "node" && isMedia && categoryOpen ? (
                        <>
                            <MenuHeader title={translateStudio("studioCopy.s4692f42816c0")} description={node?.title || nodeTypeLabel(node)} onBack={() => setCategoryOpen(false)} />
                            <MenuSection label={translateStudio("studioCopy.sd9c7e7e51e73")} />
                            {assetCategoryOptions.map((option) => (
                                <MenuButton key={option.value} icon={assetCategory === option.value ? <Check /> : <Tags />} label={option.label} active={assetCategory === option.value} onClick={() => runAction(() => onSetAssetCategory(option.value))} />
                            ))}
                        </>
                    ) : menu.type === "canvas" ? (
                        <>
                            {hasMultiSelection ? (
                                <>
                                    <MenuButton
                                        icon={<LayoutTemplate className="size-4" />}
                                        label={translateStudio("studioCopy.s52bf0a321621")}
                                        detail={translateStudio("studioCopy.s854b51b0a620")}
                                        disabled={!onSpreadSelection}
                                        onClick={() => onSpreadSelection && runAction(onSpreadSelection)}
                                    />
                                    {downloadSelectionButton}
                                    <MenuDivider />
                                </>
                            ) : null}
                            <MenuButton icon={<Plus className="size-4" />} label={translateStudio("studioCopy.s771b4e0346ae")} expanded={addOpen} onClick={() => setAddOpen((value) => !value)} />
                            <MenuButton icon={<Upload className="size-4" />} label={translateStudio("studioCopy.sbad56e0276b4")} onClick={() => runAction(onUpload)} />
                            {!isProjectLinked ? <MenuButton icon={<FolderOpen className="size-4" />} label={translateStudio("studioCopy.s982ead6c444f")} onClick={() => runAction(onOpenAssets)} /> : null}
                            <MenuDivider />
                            <MenuButton icon={<Undo2 className="size-4" />} label={translateStudio("studioCopy.s926a50b98ece")} shortcut="⌘Z" disabled={!canUndo} onClick={() => runAction(onUndo)} />
                            <MenuButton icon={<Redo2 className="size-4" />} label={translateStudio("studioCopy.s03717b6f1070")} shortcut="⇧⌘Z" disabled={!canRedo} onClick={() => runAction(onRedo)} />
                            <MenuButton icon={<Clipboard className="size-4" />} label={translateStudio("studioCopy.s335179267471")} shortcut="⌘V" disabled={!canPaste} onClick={() => runAction(onPaste)} />
                        </>
                    ) : menu.type === "node" && hasMultiSelection ? (
                        <>
                            <MenuHeader title={translateStudio("studioCopy.s6101fab159c9", { p0: selectedCount })} />
                            <MenuSection label={translateStudio("studioCopy.sc44dca9aefa4")} />
                            <MenuButton
                                icon={<LayoutTemplate />}
                                label={translateStudio("studioCopy.s52bf0a321621")}
                                detail={translateStudio("studioCopy.s854b51b0a620")}
                                disabled={!onSpreadSelection}
                                onClick={() => onSpreadSelection && runAction(onSpreadSelection)}
                            />
                            <MenuDivider />
                            <MenuButton icon={<Copy />} label={translateStudio("studioCopy.s50b320d801a5", { p0: selectedCount })} shortcut="⌘C" disabled={!onCopySelection} onClick={() => onCopySelection && runAction(onCopySelection)} />
                            {downloadSelectionButton}
                            <MenuButton icon={<AtSign />} label={translateStudio("studioCopy.s8266447aed12")} disabled={!onSendToAgent} onClick={() => onSendToAgent && runAction(onSendToAgent)} />
                            <MenuButton icon={<Trash2 />} label={translateStudio("studioCopy.s60fd860a2766", { p0: selectedCount })} danger disabled={!onDeleteSelection} onClick={() => onDeleteSelection && runAction(onDeleteSelection)} />
                        </>
                    ) : menu.type === "node" ? (
                        <>
                            {isCharacterReference ? (
                                <>
                                    <MenuHeader title={translateStudio("studioCopy.sb2fc88ef97b3")} description={node?.metadata?.characterName || node?.title} />
                                    <MenuSection label={translateStudio("studioCopy.s7898a8df70b4")} />
                                    <MenuButton icon={<UserRound />} label={translateStudio("studioCopy.s6c62653cc101")} onClick={() => runAction(onEditText)} />
                                    <MenuDivider />
                                    <MenuSection label={translateStudio("studioCopy.s2410d860f093")} />
                                    <MenuButton icon={<AtSign />} label={translateStudio("studioCopy.s8266447aed12")} disabled={!onSendToAgent} onClick={() => onSendToAgent && runAction(onSendToAgent)} />
                                    <MenuButton icon={<Copy />} label={translateStudio("studioCopy.sbeeb7e259804")} shortcut="⌘C" onClick={() => runAction(onCopyNode)} />
                                    <MenuButton icon={<Layers3 />} label={translateStudio("studioCopy.s862389622a71")} shortcut="⌘D" onClick={() => runAction(onDuplicate)} />
                                    <MenuButton icon={<Trash2 />} label={translateStudio("studioCopy.s685e2d0bf82f")} danger onClick={() => runAction(onDelete)} />
                                </>
                            ) : isMedia ? (
                                <>
                                    <MenuHeader title={isImage ? translateStudio("studioCopy.sd24c10d37db0") : translateStudio("studioCopy.sc20f7618d330")} description={node?.title || nodeTypeLabel(node)} />
                                    <MenuSection label={translateStudio("studioCopy.seb76467f7f98")} />
                                    <MenuButton icon={<Maximize2 />} label={translateStudio("studioCopy.sf25168709a0c")} disabled={!canOpenPreview} onClick={() => runAction(onViewMedia)} />
                                    {onPublishMedia && <MenuButton icon={<CloudUpload />} label={hallLabel()} onClick={() => runAction(onPublishMedia)} />}
                                    {onAdoptToDrama ? (
                                        <MenuButton
                                            icon={<CircleCheckBig />}
                                            label={translateStudio("studioCopy.sbdcf0bb29e59")}
                                            detail={isImage ? translateStudio("studioCopy.sf9851d19f7ad") : translateStudio("studioCopy.s664b138f00c4")}
                                            disabled={!hasNodeContent}
                                            onClick={() => runAction(onAdoptToDrama)}
                                        />
                                    ) : null}
                                    {versionMenuButton}
                                    <MenuButton icon={<Tags />} label={translateStudio("studioCopy.s4692f42816c0")} chevron onClick={() => setCategoryOpen(true)} />
                                    {isImage ? <MenuButton icon={<CloudUpload />} label={translateStudio("studioCopy.s425849d675fb")} onClick={() => runAction(onUploadToArkPrivateAsset)} /> : null}
                                    <MenuDivider />
                                    <MenuSection label={translateStudio("studioCopy.s2410d860f093")} />
                                    <MenuButton icon={<AtSign />} label={translateStudio("studioCopy.s8266447aed12")} disabled={!onSendToAgent} onClick={() => onSendToAgent && runAction(onSendToAgent)} />
                                    <MenuButton icon={<Copy />} label={translateStudio("studioCopy.sf352dbc5b84e")} shortcut="⌘C" onClick={() => runAction(onCopyNode)} />
                                    {isImage ? <MenuButton icon={<Clipboard />} label={translateStudio("studioCopy.s4c2b82e6b7ea")} disabled={!hasNodeContent} onClick={() => runAction(onCopyContent)} /> : null}
                                    <MenuButton icon={<Link2 />} label={isImage ? translateStudio("studioCopy.s81d0d0bff6fd") : translateStudio("studioCopy.s2c2beb676c5f")} disabled={!canCopyMediaUrl} onClick={() => runAction(onCopyMediaUrl)} />
                                    <MenuButton icon={<Copy />} label={translateStudio("studioCopy.s943945f5e77f")} onClick={() => runAction(onCreateGenerationCopy)} />
                                    <MenuButton icon={<Layers3 />} label={translateStudio("studioCopy.s466cced9c814")} shortcut="⌘D" onClick={() => runAction(onDuplicate)} />
                                    <MenuButton icon={<Trash2 />} label={translateStudio("studioCopy.s685e2d0bf82f")} danger onClick={() => runAction(onDelete)} />
                                </>
                            ) : (
                                <>
                                    <MenuHeader title={node?.title || nodeTypeLabel(node)} />
                                    <MenuSection label={translateStudio("studioCopy.s48505db2f27d")} />
                                    {isFrame ? (
                                        <>
                                            <MenuButton
                                                icon={isFolder ? <FolderOpen /> : <PanelTop />}
                                                label={
                                                    node?.metadata?.frame?.collapsed
                                                        ? translateStudio("studioCopy.sf37b8e7538b1", { p0: isFolder ? translateStudio("studioCopy.s7c7802d8adae") : translateStudio("studioCopy.s165ef1ff9181") })
                                                        : translateStudio("studioCopy.sffa997cb0554", { p0: isFolder ? translateStudio("studioCopy.s7c7802d8adae") : translateStudio("studioCopy.s165ef1ff9181") })
                                                }
                                                onClick={() => runAction(onToggleFrame)}
                                            />
                                            {!isFolder ? <MenuButton icon={<PanelTop />} label={translateStudio("studioCopy.sc322d876cf60")} chevron onClick={() => setFrameColorOpen(true)} /> : null}
                                        </>
                                    ) : (
                                        <MenuButton icon={<FolderPlus />} label={translateStudio("studioCopy.s2048c3b0e524")} disabled={!canSaveAsset} onClick={() => runAction(onSaveAsset)} />
                                    )}
                                    {isText ? <MenuButton icon={<Maximize2 />} label={translateStudio("studioCopy.s857b73853b9e")} onClick={() => runAction(onEditText)} /> : null}
                                    {isDrawing ? <MenuButton icon={<Pencil />} label={translateStudio("studioCopy.s5f9182734ce1")} onClick={() => runAction(onOpenDrawing)} /> : null}
                                    {isAudio ? versionMenuButton : null}
                                    {isText ? <MenuButton icon={<ImageIcon />} label={translateStudio("studioCopy.s53fa101a6646")} disabled={!canGenerateFromText} onClick={() => runAction(onGenerateImage)} /> : null}
                                    {onCreateDramaFromStoryboard ? (
                                        <MenuButton icon={<Clapperboard />} label={translateStudio("studioCopy.sf1524c6c3968")} detail={translateStudio("studioCopy.s3dbf10a08a50")} onClick={() => runAction(onCreateDramaFromStoryboard)} />
                                    ) : null}
                                    <MenuDivider />
                                    <MenuSection label={translateStudio("studioCopy.s8e12e1382406")} />
                                    <MenuButton icon={<AtSign />} label={translateStudio("studioCopy.s8266447aed12")} disabled={!onSendToAgent} onClick={() => onSendToAgent && runAction(onSendToAgent)} />
                                    <MenuButton
                                        icon={<Copy />}
                                        label={
                                            isFrame ? translateStudio("studioCopy.s82d46a345baa", { p0: isFolder ? translateStudio("studioCopy.s7c7802d8adae") : translateStudio("studioCopy.s165ef1ff9181") }) : translateStudio("studioCopy.sf352dbc5b84e")
                                        }
                                        shortcut="⌘C"
                                        onClick={() => runAction(onCopyNode)}
                                    />
                                    {isText ? <MenuButton icon={<Clipboard />} label={translateStudio("studioCopy.sbefad318258f")} disabled={!hasNodeContent} onClick={() => runAction(onCopyContent)} /> : null}
                                    <MenuButton
                                        icon={<Copy />}
                                        label={
                                            isFrame ? translateStudio("studioCopy.s4dbdf17326e5", { p0: isFolder ? translateStudio("studioCopy.s7c7802d8adae") : translateStudio("studioCopy.s165ef1ff9181") }) : translateStudio("studioCopy.s466cced9c814")
                                        }
                                        shortcut="⌘D"
                                        onClick={() => runAction(onDuplicate)}
                                    />
                                    <MenuButton icon={<Clipboard />} label={translateStudio("studioCopy.s335179267471")} shortcut="⌘V" disabled={!canPaste} onClick={() => runAction(onPaste)} />
                                    <MenuButton
                                        icon={<Trash2 />}
                                        label={
                                            isFrame ? translateStudio("studioCopy.sc0620a1380c9", { p0: isFolder ? translateStudio("studioCopy.s7c7802d8adae") : translateStudio("studioCopy.s165ef1ff9181") }) : translateStudio("studioCopy.s685e2d0bf82f")
                                        }
                                        danger
                                        onClick={() => runAction(onDelete)}
                                    />
                                </>
                            )}
                        </>
                    ) : (
                        <>
                            <MenuHeader title={translateStudio("studioCopy.sa5574109f020")} />
                            <MenuButton icon={<Trash2 className="size-4" />} label={translateStudio("studioCopy.s92e11347ed70")} danger onClick={() => runAction(onDelete)} />
                        </>
                    )}
                </div>
            </SpotlightSurface>

            <AnimatePresence>
                {menu.type === "canvas" && addOpen ? (
                    <AddNodeContextMenu
                        parentPosition={position}
                        workspaceMode={workspaceMode}
                        isProjectLinked={isProjectLinked}
                        onAddNode={(type) => runAction(() => onAddNode(type))}
                        onAddFolder={() => runAction(onAddFolder)}
                        onChooseStyle={() => runAction(onChooseStyle)}
                        onOpenPrevis={() => runAction(() => onOpenPrevis(menu.position))}
                        onUpload={() => runAction(onUpload)}
                        onOpenAssets={() => runAction(onOpenAssets)}
                        onOpenProjectCharacters={() => runAction(onOpenProjectCharacters)}
                        onOpenPoseLibrary={onOpenPoseLibrary ? () => runAction(onOpenPoseLibrary) : undefined}
                    />
                ) : null}
            </AnimatePresence>
        </>
    );
}

function AddNodeContextMenu({
    parentPosition,
    workspaceMode,
    isProjectLinked,
    onAddNode,
    onAddFolder,
    onChooseStyle,
    onOpenPrevis,
    onUpload,
    onOpenAssets,
    onOpenProjectCharacters,
    onOpenPoseLibrary,
}: {
    parentPosition: { left: number; top: number };
    workspaceMode: CanvasWorkspaceMode;
    isProjectLinked: boolean;
    onAddNode: (type: CanvasNodeTypeId) => void;
    onAddFolder: () => void;
    onChooseStyle: () => void;
    onOpenPrevis: () => void;
    onUpload: () => void;
    onOpenAssets: () => void;
    onOpenProjectCharacters: () => void;
    onOpenPoseLibrary?: () => void;
}) {
    const theme = canvasThemes[useActiveTheme()];
    const installations = usePluginStore((state) => state.installations);
    const pluginStates = usePluginStore((state) => state.pluginStates);
    const left = getSubmenuLeft(parentPosition.left);
    const createContext: AddNodeMenuContext = {
        workspaceMode,
        isProjectLinked,
        enabledPluginIds: new Set(installations.filter((item) => pluginStates[item.manifest.id]?.effectiveEnabled ?? item.enabled).map((item) => item.manifest.id)),
        handlers: {
            onAddText: () => onAddNode(CanvasNodeType.Text),
            onAddImage: () => onAddNode(CanvasNodeType.Image),
            onAddVideo: () => onAddNode(CanvasNodeType.Video),
            onAddAudio: () => onAddNode(CanvasNodeType.Audio),
            onAddScript: () => onAddNode(CanvasNodeType.Script),
            onAddFrame: () => onAddNode(CanvasNodeType.Frame),
            onAddFolder,
            onAddDrawing: () => onAddNode(CanvasNodeType.Drawing),
            onAddExtensionNode: onAddNode,
            onAddWorkflow: () => onAddNode(CanvasNodeType.Config),
            onChooseStyle,
            onOpenPrevis,
            onUpload,
            onOpenMyAssets: onOpenAssets,
            onOpenProjectCharacters,
            onOpenPoseLibrary,
        },
    };
    const commands: CanvasCreateCommand[] = resolveAddNodeMenuCommands(createContext).map((command) => ({
        id: command.id,
        label: command.label,
        icon: command.icon,
        badge: command.badge,
        section: command.section,
        onClick: () => command.run(createContext),
    }));

    return (
        <SpotlightSurface
            spotlightColor={theme.toolbar.itemHover}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: aceternityMotion.duration.instant, ease: aceternityMotion.easing.enter }}
            className="canvas-context-panel aceternity-floating-panel fixed z-[var(--z-popover)] flex w-[360px] max-w-[calc(100vw-24px)] origin-top flex-col overflow-hidden rounded-[var(--r-lg)] border p-2 backdrop-blur-2xl backdrop-saturate-150"
            contentClassName="thin-scrollbar relative z-[1] min-h-0 overflow-y-auto overscroll-contain"
            style={{ left, "--canvas-context-anchor-y": `${parentPosition.top}px`, background: theme.spatial.elevated, borderColor: theme.toolbar.border, color: theme.node.text } as CSSProperties}
            onContextMenu={(event) => event.preventDefault()}
            onPointerDown={(event) => event.stopPropagation()}
        >
            <CanvasCreateMenu commands={commands} />
        </SpotlightSurface>
    );
}

function MenuHeader({ title, description, onBack }: { title: string; description?: string; onBack?: () => void }) {
    const theme = canvasThemes[useActiveTheme()];
    return (
        <div className="mb-1 flex items-center gap-1.5 px-2 pb-1.5 pt-1.5">
            {onBack ? (
                <button
                    type="button"
                    onClick={onBack}
                    className="grid size-6 shrink-0 place-items-center rounded-[var(--r-md)] outline-none transition-colors hover:bg-[var(--menu-hover)] focus-visible:ring-2"
                    aria-label={translateStudio("studioCopy.s7a19f657c486")}
                >
                    <ArrowLeft className="size-3.5" />
                </button>
            ) : null}
            <span className="min-w-0">
                <span className="block truncate font-semibold leading-5" style={{ fontSize: "var(--fs-ui)" }}>
                    {title}
                </span>
                {description && description !== title ? (
                    <span className="block truncate leading-4" style={{ color: theme.node.muted, fontSize: "var(--fs-label)" }}>
                        {description}
                    </span>
                ) : null}
            </span>
        </div>
    );
}

const FRAME_COLOR_OPTIONS: Array<{ value: CanvasFrameColor; label: string; swatch: string }> = [
    { value: "blue", label: translateStudio("studioCopy.s67035e6b7f82"), swatch: "#5b8def" },
    { value: "green", label: translateStudio("studioCopy.s30c83dc25b12"), swatch: "#56a978" },
    { value: "violet", label: translateStudio("studioCopy.s2ed9c6fabac2"), swatch: "#9b68d0" },
    { value: "amber", label: translateStudio("studioCopy.sd5234258fd84"), swatch: "#d99a36" },
    { value: "rose", label: translateStudio("studioCopy.s37dce6b5edc7"), swatch: "#d96976" },
    { value: "teal", label: translateStudio("studioCopy.sd76f2cfec994"), swatch: "#42a6a0" },
    { value: "slate", label: translateStudio("studioCopy.s051e67d913f4"), swatch: "#7c8492" },
];

function MenuSection({ label }: { label: string }) {
    const theme = canvasThemes[useActiveTheme()];
    return (
        <div className="px-2 pb-1 pt-1.5 font-medium leading-4" style={{ color: theme.node.faint, fontSize: "var(--fs-label)" }}>
            {label}
        </div>
    );
}

function MenuButton({
    icon,
    label,
    detail,
    shortcut,
    badge,
    chevron = false,
    expanded,
    active = false,
    disabled = false,
    danger = false,
    onClick,
}: {
    icon: ReactNode;
    label: string;
    detail?: string;
    shortcut?: string;
    badge?: string;
    chevron?: boolean;
    expanded?: boolean;
    active?: boolean;
    disabled?: boolean;
    danger?: boolean;
    onClick?: () => void;
}) {
    const theme = canvasThemes[useActiveTheme()];
    const color = danger ? theme.accent.danger : theme.node.text;
    // 菜单项默认无边无底：图标裸放、hover 只提亮表面，危险项改用淡红底。
    return (
        <button
            type="button"
            className={`canvas-menu-item group flex w-full items-center gap-2.5 rounded-[var(--r-md)] px-2.5 text-left outline-none enabled:hover:bg-[var(--menu-item-hover)] focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-40 ${detail ? "min-h-11 py-1.5" : "h-9"}`}
            style={{ color, background: active ? theme.toolbar.activeBg : undefined, "--menu-item-hover": danger ? `${theme.accent.danger}1a` : "var(--menu-hover)" } as CSSProperties}
            disabled={disabled}
            aria-expanded={expanded}
            onClick={onClick}
        >
            <span className={`canvas-menu-item-icon grid size-4 shrink-0 place-items-center [&_svg]:size-4 [&_svg]:stroke-[1.75] ${detail ? "self-start mt-0.5" : ""} ${danger || active ? "" : "opacity-60 group-hover:opacity-100"}`}>{icon}</span>
            <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 font-medium leading-5" style={{ fontSize: "var(--fs-ui)" }}>
                    <span className="truncate">{label}</span>
                    {badge ? (
                        <span className="rounded-[var(--r-xs)] px-1 font-medium leading-4 tabular-nums" style={{ background: "var(--menu-hover)", color: theme.node.muted, fontSize: "var(--fs-label)" }}>
                            {badge}
                        </span>
                    ) : null}
                </span>
                {detail ? (
                    <span className="block truncate leading-4" style={{ color: theme.node.muted, fontSize: "var(--fs-label)" }}>
                        {detail}
                    </span>
                ) : null}
            </span>
            {shortcut ? (
                <kbd className="shrink-0 font-sans tracking-[.04em] tabular-nums" style={{ color: theme.node.faint, fontSize: "var(--fs-label)" }}>
                    {shortcut}
                </kbd>
            ) : null}
            {chevron || expanded !== undefined ? (
                <span aria-hidden className="grid size-5 shrink-0 place-items-center rounded-[var(--r-sm)]" style={{ color: expanded ? theme.node.text : theme.node.faint, background: expanded ? theme.toolbar.activeBg : undefined }}>
                    <ChevronRight className="size-3.5" />
                </span>
            ) : null}
        </button>
    );
}

function MenuDivider() {
    const theme = canvasThemes[useActiveTheme()];
    return <div role="separator" className="mx-2 my-1 h-px" style={{ background: theme.toolbar.border, opacity: 0.7 }} />;
}

function getContextMenuPosition(menu: ContextMenuState) {
    if (typeof window === "undefined") return { left: menu.x, top: menu.y };
    const width = 224;
    return {
        left: clamp(menu.x, 12, Math.max(12, window.innerWidth - width - 12)),
        top: menu.y,
    };
}

function getSubmenuLeft(parentLeft: number) {
    if (typeof window === "undefined") return parentLeft + 192;
    return parentLeft + 224 + 8 + 360 <= window.innerWidth - 12 ? parentLeft + 232 : Math.max(12, parentLeft - 368);
}

function clamp(value: number, min: number, max: number) {
    return Math.min(Math.max(value, min), max);
}

function nodeTypeLabel(node?: CanvasNodeData | null) {
    if (!node) return translateStudio("studioCopy.s2410d860f093");
    if (node.type === CanvasNodeType.Image) return translateStudio("studioCopy.s8f3b367c321e");
    if (node.type === CanvasNodeType.Text) return translateStudio("studioCopy.sb8e995bcc0ad");
    if (node.type === CanvasNodeType.Script) return translateStudio("studioCopy.sb16d252a512c");
    if (node.type === CanvasNodeType.Skill) return translateStudio("studioCopy.s241135fdf265");
    if (node.type === CanvasNodeType.Video) return translateStudio("studioCopy.s991381c6cccc");
    if (node.type === CanvasNodeType.Audio) return translateStudio("studioCopy.sd5c7a60b8248");
    if (node.type === CanvasNodeType.Drawing) return translateStudio("studioCopy.s3877583eb03c");
    if (node.type === CanvasNodeType.Frame) return isCanvasFolderNode(node) ? translateStudio("studioCopy.s7c7802d8adae") : translateStudio("studioCopy.s165ef1ff9181");
    return translateStudio("studioCopy.s21a106ccdc8b");
}
