import { useEffect, useRef } from 'react';
import type { ProductDefinition, Vec2 } from '../core/types';
import type { LoadedModel } from '../core/three/modelLoader';
import { SceneController } from '../core/three/sceneController';

interface Props {
  product: ProductDefinition;
  model: LoadedModel | null;
  designCanvas: HTMLCanvasElement;
  options: Record<string, string>;
  innerColor: string;
  loading: boolean;
  progress: number;
  error: string | null;
  mini: boolean;
  onPick: (uv: Vec2 | null) => void;
  onExpand: () => void;
  onController: (c: SceneController | null) => void;
}

export function Viewer3D(props: Props) {
  const { product, model, designCanvas, options, innerColor, mini, onController } = props;
  const hostRef = useRef<HTMLDivElement>(null);
  const ctrlRef = useRef<SceneController | null>(null);
  const onPickRef = useRef(props.onPick);
  onPickRef.current = props.onPick;

  useEffect(() => {
    let created: SceneController | null = null;
    try {
      created = new SceneController(hostRef.current!);
    } catch (e) {
      console.error('WebGL unavailable', e);
    }
    if (!created) return;
    const ctrl = created;
    ctrl.onPick = (uv) => onPickRef.current(uv);
    ctrlRef.current = ctrl;
    onController(ctrl);
    return () => {
      onController(null);
      ctrl.dispose();
      ctrlRef.current = null;
    };
  }, [onController]);

  useEffect(() => {
    const c = ctrlRef.current;
    if (!c || !model) return;
    c.setDesignCanvas(designCanvas);
    c.setModel(model);
    c.textureUpdated();
  }, [model, designCanvas]);

  useEffect(() => {
    ctrlRef.current?.applyVisualRules(product, options);
  }, [product, options, model]);

  useEffect(() => {
    ctrlRef.current?.setInnerColor(innerColor);
  }, [innerColor, model]);

  return (
    <div className={`viewer3d${mini ? ' mini' : ''}`}>
      <div className="viewer3d-host" ref={hostRef} />
      {props.loading && (
        <div className="viewer3d-loading" role="status">
          <div className="spinner" />
          <span>{Math.round(props.progress * 100)}%</span>
        </div>
      )}
      {props.error && <div className="viewer3d-error">Could not load 3D model: {props.error}</div>}
      {mini ? (
        <button className="viewer3d-badge" onClick={props.onExpand} title="Open 3D view">
          3D ⤢
        </button>
      ) : (
        <div className="viewer3d-actions">
          <button className="chip" onClick={() => ctrlRef.current?.resetView()}>
            Reset view
          </button>
          <span className="viewer3d-hint">Drag to rotate · scroll to zoom · click a panel to select it</span>
        </div>
      )}
    </div>
  );
}
