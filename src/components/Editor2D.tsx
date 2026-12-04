import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type WheelEvent as ReactWheelEvent,
} from 'react';
import type { Configuration, Layer, ProductDefinition, Vec2 } from '../core/types';
import type { SurfaceMap } from '../core/geometry/surfaceMap';
import type { ConfigAction } from '../core/state/configuration';
import { applyAffine, multiplyAffine, scaleAffine, translateAffine } from '../core/geometry/affine';
import { renderAtlas, type ImageCache } from '../core/render/designRenderer';
import {
  hitTestLayers,
  layerAtlasCorners,
  layerLocalBox,
  sectionAt,
  sectionAtlasRotation,
} from '../core/render/layerGeometry';

interface Props {
  product: ProductDefinition;
  config: Configuration;
  surface: SurfaceMap | null;
  images: ImageCache;
  renderVersion: number;
  selectedLayerId: string | null;
  activeSectionId: string | null;
  onSelectLayer: (id: string | null) => void;
  onSelectSection: (id: string | null) => void;
  dispatch: Dispatch<ConfigAction>;
  canUndo: boolean;
  canRedo: boolean;
}

type Gesture =
  | { kind: 'move'; layer: Layer; startUV: Vec2 }
  | { kind: 'scale'; layer: Layer; startDist: number }
  | { kind: 'rotate'; layer: Layer }
  | { kind: 'pan'; startClient: Vec2; startPan: Vec2; moved: boolean };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function Editor2D(props: Props) {
  const {
    product,
    config,
    surface,
    images,
    renderVersion,
    selectedLayerId,
    activeSectionId,
    onSelectLayer,
    onSelectSection,
    dispatch,
  } = props;
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<Vec2>([0, 0]);
  const [hoverSection, setHoverSection] = useState<string | null>(null);
  const gesture = useRef<Gesture | null>(null);

  useLayoutEffect(() => {
    const el = wrapRef.current!;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Atlas UV → CSS pixels
  const view = useMemo(() => {
    const S = Math.max(10, Math.min(box.w, box.h) * 0.94 * zoom);
    return multiplyAffine(translateAffine((box.w - S) / 2 + pan[0], (box.h - S) / 2 + pan[1]), scaleAffine(S));
  }, [box, zoom, pan]);
  const S = view.a;

  /* ---------------- canvas rendering ---------------- */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !box.w) return;
    const raf = requestAnimationFrame(() => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(box.w * dpr)) canvas.width = Math.round(box.w * dpr);
      if (canvas.height !== Math.round(box.h * dpr)) canvas.height = Math.round(box.h * dpr);
      const ctx = canvas.getContext('2d')!;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const deviceView = multiplyAffine(scaleAffine(dpr), view);
      // Sheet behind the dieline
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#e6e4e0';
      ctx.shadowColor = 'rgba(0,0,0,0.12)';
      ctx.shadowBlur = 18;
      ctx.beginPath();
      ctx.roundRect(view.e, view.f, S, S, 10);
      ctx.fill();
      ctx.shadowBlur = 0;
      if (surface) {
        renderAtlas(ctx, surface, config, product, images, { view: deviceView, background: null, bleedPx: 0 });
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [config, surface, product, images, view, box, S, renderVersion]);

  /* ---------------- pointer helpers ---------------- */
  const toUV = useCallback(
    (clientX: number, clientY: number): Vec2 => {
      const r = wrapRef.current!.getBoundingClientRect();
      return [(clientX - r.left - view.e) / S, (clientY - r.top - view.f) / S];
    },
    [view, S],
  );

  const selected = config.layers.find((l) => l.id === selectedLayerId) ?? null;

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!surface) return;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    const handle = (e.target as SVGElement).dataset?.handle;
    const uv = toUV(e.clientX, e.clientY);
    if (handle && selected) {
      dispatch({ type: 'checkpoint' });
      const section = surface.sections[selected.sectionId];
      if (handle === 'rotate') {
        gesture.current = { kind: 'rotate', layer: selected };
      } else {
        const b = layerLocalBox(selected, section, config, product);
        const p = applyAffine(section.fromAtlas, uv);
        gesture.current = { kind: 'scale', layer: selected, startDist: Math.hypot(p[0] - b.cx, p[1] - b.cy) || 1e-6 };
      }
      return;
    }
    const hit = hitTestLayers(uv, surface, config, product);
    if (hit) {
      onSelectLayer(hit.id);
      onSelectSection(hit.sectionId);
      dispatch({ type: 'checkpoint' });
      gesture.current = { kind: 'move', layer: hit, startUV: uv };
      return;
    }
    const section = sectionAt(uv, surface);
    onSelectLayer(null);
    if (section) onSelectSection(section.id);
    gesture.current = { kind: 'pan', startClient: [e.clientX, e.clientY], startPan: pan, moved: false };
  };

  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!surface) return;
    const g = gesture.current;
    const uv = toUV(e.clientX, e.clientY);
    if (!g) {
      setHoverSection(sectionAt(uv, surface)?.id ?? null);
      return;
    }
    if (g.kind === 'pan') {
      const dx = e.clientX - g.startClient[0];
      const dy = e.clientY - g.startClient[1];
      if (Math.abs(dx) + Math.abs(dy) > 3) g.moved = true;
      if (g.moved) setPan([g.startPan[0] + dx, g.startPan[1] + dy]);
      return;
    }
    const section = surface.sections[g.layer.sectionId];
    if (!section) return;
    const p = applyAffine(section.fromAtlas, uv);
    if (g.kind === 'move') {
      const p0 = applyAffine(section.fromAtlas, g.startUV);
      dispatch({
        type: 'updateLayer',
        id: g.layer.id,
        record: false,
        patch: {
          x: clamp(g.layer.x + (p[0] - p0[0]) / section.width, -0.5, 1.5),
          y: clamp(g.layer.y + (p[1] - p0[1]) / section.height, -0.5, 1.5),
        },
      });
    } else if (g.kind === 'scale') {
      const b = layerLocalBox(g.layer, section, config, product);
      const d = Math.hypot(p[0] - b.cx, p[1] - b.cy);
      dispatch({
        type: 'updateLayer',
        id: g.layer.id,
        record: false,
        patch: { size: clamp((g.layer.size * d) / g.startDist, 0.01, 3) },
      });
    } else if (g.kind === 'rotate') {
      const b = layerLocalBox(g.layer, section, config, product);
      let deg = (Math.atan2(p[1] - b.cy, p[0] - b.cx) * 180) / Math.PI + 90;
      const step = e.shiftKey ? 15 : 90;
      const snapped = Math.round(deg / step) * step;
      if (e.shiftKey || Math.abs(deg - snapped) < 4) deg = snapped;
      dispatch({ type: 'updateLayer', id: g.layer.id, record: false, patch: { rotation: ((deg % 360) + 360) % 360 } });
    }
  };

  /** When a layer is dropped onto another panel, re-home it there keeping its visual placement. */
  const rehomeLayer = (layerId: string) => {
    if (!surface) return;
    const layer = config.layers.find((l) => l.id === layerId);
    if (!layer) return;
    const from = surface.sections[layer.sectionId];
    const center = applyAffine(from.toAtlas, [layer.x * from.width, layer.y * from.height]);
    const to = sectionAt(center, surface);
    if (!to || to.id === from.id) return;
    const local = applyAffine(to.fromAtlas, center);
    dispatch({
      type: 'updateLayer',
      id: layer.id,
      record: false,
      patch: {
        sectionId: to.id,
        x: local[0] / to.width,
        y: local[1] / to.height,
        size: (layer.size * from.width) / to.width,
        rotation: (((layer.rotation + sectionAtlasRotation(from) - sectionAtlasRotation(to)) % 360) + 360) % 360,
      },
    });
    onSelectSection(to.id);
  };

  const onPointerUp = () => {
    const g = gesture.current;
    gesture.current = null;
    if (g?.kind === 'move') rehomeLayer(g.layer.id);
  };

  const onWheel = (e: ReactWheelEvent) => {
    if (!e.ctrlKey && !e.metaKey) return;
    setZoom((z) => clamp(z * (e.deltaY < 0 ? 1.1 : 0.9), 0.5, 4));
  };

  /* ---------------- overlay geometry ---------------- */
  const toScreen = (p: Vec2): Vec2 => applyAffine(view, p);
  const pts = (poly: Vec2[]) => poly.map((p) => toScreen(p).join(',')).join(' ');

  let selectionOverlay: ReactElement | null = null;
  if (selected && surface) {
    const corners = layerAtlasCorners(selected, surface, config, product)?.map(toScreen);
    if (corners) {
      const center: Vec2 = [
        corners.reduce((s, c) => s + c[0], 0) / 4,
        corners.reduce((s, c) => s + c[1], 0) / 4,
      ];
      const topMid: Vec2 = [(corners[0][0] + corners[1][0]) / 2, (corners[0][1] + corners[1][1]) / 2];
      const len = Math.hypot(topMid[0] - center[0], topMid[1] - center[1]) || 1;
      const rot: Vec2 = [
        topMid[0] + ((topMid[0] - center[0]) / len) * 26,
        topMid[1] + ((topMid[1] - center[1]) / len) * 26,
      ];
      selectionOverlay = (
        <g className="selection">
          <polygon points={corners.map((c) => c.join(',')).join(' ')} className="selection-box" />
          <line x1={topMid[0]} y1={topMid[1]} x2={rot[0]} y2={rot[1]} className="selection-stem" />
          <circle cx={rot[0]} cy={rot[1]} r={9} data-handle="rotate" className="handle handle-rotate" />
          {corners.map((c, i) => (
            <rect
              key={i}
              x={c[0] - 6}
              y={c[1] - 6}
              width={12}
              height={12}
              rx={2}
              data-handle={`scale-${i}`}
              className="handle"
            />
          ))}
        </g>
      );
    }
  }

  const labelSection = hoverSection ?? activeSectionId;

  return (
    <div className="editor2d" ref={wrapRef} onWheel={onWheel}>
      <canvas ref={canvasRef} className="editor2d-canvas" />
      <svg
        className="editor2d-overlay"
        width={box.w}
        height={box.h}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => setHoverSection(null)}
        role="application"
        aria-label="2D design editor"
      >
        {surface &&
          surface.order.map((id) => {
            const s = surface.sections[id];
            return (
              <polygon
                key={id}
                points={pts(s.hull)}
                className={`section-outline${id === activeSectionId ? ' active' : ''}${id === hoverSection ? ' hover' : ''}`}
              />
            );
          })}
        {surface && labelSection && surface.sections[labelSection] && (
          <SectionLabel
            text={surface.sections[labelSection].def.label}
            at={toScreen(
              applyAffine(surface.sections[labelSection].toAtlas, [
                surface.sections[labelSection].width / 2,
                surface.sections[labelSection].height * (surface.sections[labelSection].def.shape === 'triangle' ? 0.88 : 0.5),
              ]),
            )}
          />
        )}
        {selectionOverlay}
      </svg>
      {!surface && <div className="editor2d-loading">Preparing print layout…</div>}
      <div className="editor2d-toolbar">
        <button onClick={() => dispatch({ type: 'undo' })} disabled={!props.canUndo} title="Undo (Ctrl+Z)">
          ↶
        </button>
        <button onClick={() => dispatch({ type: 'redo' })} disabled={!props.canRedo} title="Redo (Ctrl+Shift+Z)">
          ↷
        </button>
        <span className="sep" />
        <button onClick={() => setZoom((z) => clamp(z / 1.2, 0.5, 4))} title="Zoom out">
          −
        </button>
        <button
          className="zoom-label"
          onClick={() => {
            setZoom(1);
            setPan([0, 0]);
          }}
          title="Fit to screen"
        >
          {zoom === 1 && pan[0] === 0 && pan[1] === 0 ? 'Zoom: Fit' : `${Math.round(zoom * 100)}%`}
        </button>
        <button onClick={() => setZoom((z) => clamp(z * 1.2, 0.5, 4))} title="Zoom in">
          +
        </button>
      </div>
    </div>
  );
}

function SectionLabel({ text, at }: { text: string; at: Vec2 }) {
  return (
    <g className="section-label" transform={`translate(${at[0]},${at[1]})`}>
      <rect x={-text.length * 3.4 - 8} y={-11} width={text.length * 6.8 + 16} height={22} rx={11} />
      <text textAnchor="middle" dominantBaseline="central">
        {text}
      </text>
    </g>
  );
}
