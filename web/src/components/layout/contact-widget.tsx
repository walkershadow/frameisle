import { useEffect, useId, useRef, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { ExternalLink, Headphones, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import "./contact-widget.css";

const MARGIN = 12;
const BUTTON_WIDTH = 84;
const BUTTON_HEIGHT = 68;

function constrain(x: number, y: number) {
    return {
        x: Math.max(MARGIN, Math.min(x, window.innerWidth - BUTTON_WIDTH - MARGIN)),
        y: Math.max(MARGIN, Math.min(y, window.innerHeight - BUTTON_HEIGHT - MARGIN)),
    };
}

export function ContactWidget() {
    const { t } = useTranslation();
    const id = useId();
    const root = useRef<HTMLDivElement>(null);
    const trigger = useRef<HTMLButtonElement>(null);
    const closeButton = useRef<HTMLButtonElement>(null);
    const drag = useRef<{ pointer: number; x: number; y: number; originX: number; originY: number } | null>(null);
    const dragged = useRef(false);
    const [open, setOpen] = useState(false);
    const [position, setPosition] = useState(() => constrain(window.innerWidth - BUTTON_WIDTH - MARGIN, window.innerHeight * 0.65));
    const [viewport, setViewport] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }));
    const close = () => {
        setOpen(false);
        trigger.current?.focus({ preventScroll: true });
    };
    useEffect(() => {
        const resize = () => {
            setViewport({ width: window.innerWidth, height: window.innerHeight });
            setPosition((current) => constrain(current.x, current.y));
        };
        window.addEventListener("resize", resize);
        return () => window.removeEventListener("resize", resize);
    }, []);
    useEffect(() => {
        if (!open) return;
        closeButton.current?.focus({ preventScroll: true });
        const escape = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                event.stopPropagation();
                setOpen(false);
                trigger.current?.focus({ preventScroll: true });
            }
        };
        const outside = (event: globalThis.PointerEvent) => {
            if (!root.current?.contains(event.target as Node)) setOpen(false);
        };
        document.addEventListener("keydown", escape);
        document.addEventListener("pointerdown", outside);
        return () => {
            document.removeEventListener("keydown", escape);
            document.removeEventListener("pointerdown", outside);
        };
    }, [open]);
    const move = (event: PointerEvent<HTMLButtonElement>) => {
        const current = drag.current;
        if (!current || current.pointer !== event.pointerId) return;
        const dx = event.clientX - current.x;
        const dy = event.clientY - current.y;
        if (!dragged.current && Math.hypot(dx, dy) < 6) return;
        dragged.current = true;
        setPosition(constrain(current.originX + dx, current.originY + dy));
    };
    const panelWidth = Math.min(320, viewport.width - MARGIN * 2);
    const panelLeft = Math.max(MARGIN, Math.min(position.x - panelWidth - MARGIN, viewport.width - panelWidth - MARGIN));
    const panelTop = Math.max(MARGIN, Math.min(position.y - 80, viewport.height - 220));
    return createPortal(
        <div ref={root} className="contact-widget" data-canvas-no-zoom data-canvas-wheel-scroll>
            <button
                ref={trigger}
                type="button"
                className="contact-widget-trigger"
                style={{ left: position.x, top: position.y }}
                aria-label={t("contact.title")}
                aria-expanded={open}
                aria-controls={open ? id : undefined}
                aria-haspopup="dialog"
                title={t("contact.move")}
                onPointerDown={(event) => {
                    if (event.button !== 0) return;
                    dragged.current = false;
                    drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, originX: position.x, originY: position.y };
                    event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onPointerMove={move}
                onPointerUp={(event) => {
                    if (drag.current?.pointer !== event.pointerId) return;
                    drag.current = null;
                    event.currentTarget.releasePointerCapture(event.pointerId);
                }}
                onPointerCancel={() => {
                    drag.current = null;
                    dragged.current = true;
                }}
                onLostPointerCapture={() => {
                    drag.current = null;
                }}
                onClick={(event) => {
                    if (event.detail === 0 || !dragged.current) setOpen((value) => !value);
                }}
                onKeyDown={(event) => {
                    const delta = ({ ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] } as Record<string, number[]>)[event.key];
                    if (!delta) return;
                    event.preventDefault();
                    event.stopPropagation();
                    setPosition((current) => constrain(current.x + delta[0], current.y + delta[1]));
                }}
            >
                <Headphones size={22} aria-hidden="true" />
                <span>{t("contact.title")}</span>
            </button>
            {open ? (
                <section id={id} role="dialog" aria-labelledby={`${id}-title`} className="contact-widget-panel" style={{ left: panelLeft, top: panelTop, width: panelWidth }}>
                    <header>
                        <strong id={`${id}-title`}>{t("contact.title")}</strong>
                        <button ref={closeButton} type="button" onClick={close} aria-label={t("contact.close")}>
                            <X size={18} aria-hidden="true" />
                        </button>
                    </header>
                    <p>{t("contact.description")}</p>
                    <a href="https://t.me/OHMY1000" target="_blank" rel="noopener noreferrer">
                        <span>
                            Telegram <ExternalLink size={14} aria-hidden="true" />
                        </span>
                        <small>@OHMY1000</small>
                    </a>
                </section>
            ) : null}
        </div>,
        document.body,
    );
}
