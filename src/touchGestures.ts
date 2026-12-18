// Touch gestures for the canvas, modelled on tldraw's mobile behaviour:
// one finger keeps the active tool (select, draw, marquee…), two fingers
// pinch to zoom and drag to pan, a quick double tap acts like a double click,
// and while presenting a horizontal swipe moves between steps.
import { useEffect, useRef, useState, type RefObject } from "react";

export type View = { x: number; y: number; z: number };
type Point = { x: number; y: number };

export const MIN_ZOOM = 0.15;
export const MAX_ZOOM = 3;

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const midpoint = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/**
 * Camera for a two-finger gesture. The world point that was under the
 * fingers' midpoint at the start stays under the current midpoint, so the
 * same motion zooms and pans at once. Points are relative to the canvas.
 */
export function pinchView(start: View, from: [Point, Point], to: [Point, Point]): View {
  const startDistance = Math.max(1, distance(from[0], from[1]));
  const z = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, start.z * (distance(to[0], to[1]) / startDistance)));
  const a = midpoint(from[0], from[1]);
  const b = midpoint(to[0], to[1]);
  const worldX = (a.x - start.x) / start.z;
  const worldY = (a.y - start.y) / start.z;
  return { x: b.x - worldX * z, y: b.y - worldY * z, z };
}

/** A tap is short and barely moves; two taps close in time and space are a double tap. */
export function isDoubleTap(
  previous: { t: number; x: number; y: number } | null,
  current: { t: number; x: number; y: number },
  maxDelay = 320,
  maxDistance = 30,
) {
  return !!previous && current.t - previous.t <= maxDelay && Math.hypot(current.x - previous.x, current.y - previous.y) <= maxDistance;
}

/** Horizontal swipe direction for presentation navigation, or null. */
export function swipeDirection(dx: number, dy: number, dt: number): "next" | "previous" | null {
  if (dt > 700 || Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return null;
  return dx < 0 ? "next" : "previous";
}

type Handlers = {
  view: () => View;
  setView: (view: View) => void;
  /** Abort whatever the first finger started before the second one landed. */
  cancelGesture: () => void;
  doubleTap: (event: { clientX: number; clientY: number; target: EventTarget | null }) => void;
  presenting: () => boolean;
  swipe: (direction: "next" | "previous") => void;
};

export function useCanvasTouchGestures(canvasRef: RefObject<HTMLElement | null>, handlers: Handlers) {
  const latest = useRef(handlers);
  latest.current = handlers;
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const touches = new Map<number, Point>();
    const starts = new Map<number, { x: number; y: number; t: number }>();
    // Fingers that took part in a pinch stay swallowed until they lift, so the
    // remaining finger does not suddenly start a marquee or a drag.
    const pinchFingers = new Set<number>();
    let pinch: { ids: [number, number]; from: [Point, Point]; view: View } | null = null;
    let lastTap: { t: number; x: number; y: number } | null = null;
    const local = (event: PointerEvent): Point => {
      const rect = el.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };
    const isTouch = (event: PointerEvent) => event.pointerType === "touch";
    const interactive = (event: PointerEvent) =>
      !!(event.target as Element | null)?.closest?.(
        "button,input,textarea,select,a,[contenteditable='true'],[data-media-control],.toolbar,.zoom-controls,.scene-controls,.history,.selection-bar,.tools-more-panel,.presenter-panel,.rich-format-controls",
      );

    const down = (event: PointerEvent) => {
      if (!isTouch(event) || interactive(event)) return;
      touches.set(event.pointerId, local(event));
      starts.set(event.pointerId, { x: event.clientX, y: event.clientY, t: performance.now() });
      if (touches.size >= 2 && !pinch && !latest.current.presenting()) {
        const ids = [...touches.keys()].slice(-2) as [number, number];
        latest.current.cancelGesture();
        pinch = { ids, from: [touches.get(ids[0])!, touches.get(ids[1])!], view: latest.current.view() };
        ids.forEach((id) => pinchFingers.add(id));
        lastTap = null;
        event.preventDefault();
        event.stopPropagation();
      }
    };
    const move = (event: PointerEvent) => {
      if (!isTouch(event) || !touches.has(event.pointerId)) return;
      touches.set(event.pointerId, local(event));
      if (pinch && pinch.ids.includes(event.pointerId)) {
        const a = touches.get(pinch.ids[0]);
        const b = touches.get(pinch.ids[1]);
        if (a && b) latest.current.setView(pinchView(pinch.view, pinch.from, [a, b]));
      }
      if (pinchFingers.has(event.pointerId)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    const up = (event: PointerEvent) => {
      if (!isTouch(event) || !touches.has(event.pointerId)) return;
      const start = starts.get(event.pointerId);
      touches.delete(event.pointerId);
      starts.delete(event.pointerId);
      if (pinchFingers.has(event.pointerId)) {
        pinchFingers.delete(event.pointerId);
        if (pinch?.ids.includes(event.pointerId)) pinch = null;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (!start || event.type === "pointercancel") return;
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      const now = performance.now();
      if (latest.current.presenting()) {
        const direction = swipeDirection(dx, dy, now - start.t);
        if (direction) latest.current.swipe(direction);
        return;
      }
      const tap = now - start.t < 300 && Math.hypot(dx, dy) < 10;
      if (!tap) { lastTap = null; return; }
      const current = { t: now, x: event.clientX, y: event.clientY };
      if (isDoubleTap(lastTap, current)) {
        lastTap = null;
        const { clientX, clientY, target } = event;
        // Let the regular pointerup finish (end a move, select…) before editing.
        setTimeout(() => latest.current.doubleTap({ clientX, clientY, target }), 0);
      } else lastTap = current;
    };
    // iOS Safari zooms the whole page on pinch unless its gesture events are cancelled.
    const block = (event: Event) => event.preventDefault();
    el.addEventListener("pointerdown", down, { capture: true });
    el.addEventListener("pointermove", move, { capture: true });
    el.addEventListener("pointerup", up, { capture: true });
    el.addEventListener("pointercancel", up, { capture: true });
    el.addEventListener("gesturestart", block);
    el.addEventListener("gesturechange", block);
    return () => {
      el.removeEventListener("pointerdown", down, { capture: true });
      el.removeEventListener("pointermove", move, { capture: true });
      el.removeEventListener("pointerup", up, { capture: true });
      el.removeEventListener("pointercancel", up, { capture: true });
      el.removeEventListener("gesturestart", block);
      el.removeEventListener("gesturechange", block);
    };
  }, [canvasRef]);
}

/** Matches a CSS media query and follows changes (rotation, resizing). */
export function useMediaQuery(query: string) {
  const get = () => typeof window !== "undefined" && !!window.matchMedia?.(query).matches;
  const [matches, setMatches] = useState(get);
  useEffect(() => {
    const list = window.matchMedia?.(query);
    if (!list) return;
    const sync = () => setMatches(list.matches);
    sync();
    list.addEventListener("change", sync);
    return () => list.removeEventListener("change", sync);
  }, [query]);
  return matches;
}
