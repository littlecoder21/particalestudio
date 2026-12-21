import { deleteLayer, duplicateLayer, moveLayer } from "../state/operations";
import { FileButton, LP } from "./controls";
import { useStudio } from "./context";

export function LayersPanel() {
  const { project, store, importFiles, layerStates, runtime } = useStudio();
  const rt = runtime();
  // The last layer in the array is drawn on top, so it is listed first.
  const list = [...project.layers].reverse();
  return (
    <aside className="ips-layers" aria-label="Layers">
      <header>
        <h2>Layers</h2>
        <FileButton label="＋ Image" multiple onFiles={(f) => void importFiles(f, "layer")} />
      </header>
      <ul>
        {list.map((layer) => {
          const asset = project.assets.find((a) => a.id === layer.assets[0]);
          const st = layerStates.get(layer.id);
          const count = rt?.renderer.layerCount(layer.id) ?? 0;
          return (
            <li key={layer.id} className={`${layer.id === project.activeLayer ? "on" : ""}${layer.visible ? "" : " off"}`}>
              <button type="button" className="ips-eye" aria-pressed={layer.visible} aria-label={layer.visible ? `Hide ${layer.name}` : `Show ${layer.name}`}
                onClick={() => store.updateLayer(layer.id, (l) => ({ ...l, visible: !l.visible }))}>{layer.visible ? "◉" : "○"}</button>
              <button type="button" className="ips-layer-main" onClick={() => store.update((p) => ({ ...p, activeLayer: layer.id }), { history: false })} aria-current={layer.id === project.activeLayer}>
                {asset ? <img src={asset.dataUrl} alt="" /> : <span className="ips-noimg" />}
                <span><b>{layer.name}</b>
                  <small>
                    {st?.state === "sampling" ? "sampling…" : st?.state === "error" ? `error: ${st.message ?? "failed"}` : `${(count || layer.sampling.count).toLocaleString("en-US")} particles`}
                    {layer.assets.length > 1 ? ` · ${layer.assets.length} images` : ""}
                  </small>
                </span>
              </button>
            </li>
          );
        })}
        {list.length === 0 && <li className="ips-layers-empty">No layers yet.</li>}
      </ul>
      {project.layers.length > 0 && (
        <div className="ips-layer-actions">
          <button type="button" className="s3-btn" onClick={() => store.update((p) => moveLayer(p, p.activeLayer, 1))} title="Bring forward" aria-label="Bring layer forward">↑</button>
          <button type="button" className="s3-btn" onClick={() => store.update((p) => moveLayer(p, p.activeLayer, -1))} title="Send backward" aria-label="Send layer backward">↓</button>
          <button type="button" className="s3-btn" onClick={() => store.update((p) => duplicateLayer(p, p.activeLayer))}>Duplicate</button>
          <button type="button" className="s3-btn danger" onClick={() => store.update((p) => deleteLayer(p, p.activeLayer))}>Delete</button>
        </div>
      )}
      {project.layers.length > 0 && <div className="ips-layer-opacity"><LP path="opacity" label="Layer opacity" /></div>}
    </aside>
  );
}
