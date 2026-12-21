import { useEffect, useMemo, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { EASING_NAMES } from "../animation/easing";
import type { EasingName } from "../animation/easing";
import { evaluateKeys } from "../animation/Timeline";
import { listAnimatable, readParam, resolveParam } from "../core/params";
import type { AnimLayer, Track } from "../core/types";
import { addAnimLayer, addKey, addTrack, deleteKey, removeTrack, setTrackEnabled, updateKey } from "../state/operations";
import { Range, Select, titleCase } from "./controls";
import { useStudio } from "./context";

const fmtTime = (t: number) => `${t.toFixed(2)}s`;

/** Human name of a track: "Particle size · Layer 1". */
export function trackTitle(path: string, project: ReturnType<typeof useStudio>["project"]): { label: string; owner: string } {
  const def = resolveParam(path);
  const found = listAnimatable(project).find((p) => p.full === path);
  return { label: def?.label ?? path, owner: found?.owner ?? "" };
}

export function TrackPicker({ anim }: { anim: AnimLayer }) {
  const { project, store, runtime } = useStudio();
  const [value, setValue] = useState("");
  const groups = useMemo(() => {
    const taken = new Set(anim.tracks.map((t) => t.path));
    const map = new Map<string, { full: string; label: string; group: string }[]>();
    for (const p of listAnimatable(project)) {
      if (taken.has(p.full)) continue;
      const list = map.get(p.owner) ?? [];
      list.push({ full: p.full, label: `${p.group} · ${p.label}`, group: p.group });
      map.set(p.owner, list);
    }
    return [...map.entries()];
  }, [project, anim.tracks]);
  return (
    <label className="ips-picker">
      <span className="sr-only">Add a parameter track</span>
      <select value={value} aria-label="Add a parameter track" onChange={(e) => {
        const full = e.target.value;
        setValue("");
        if (full) store.update((p) => addTrack(p, anim.id, full, runtime()?.playback.position ?? 0));
      }}>
        <option value="">＋ Animate a parameter…</option>
        {groups.map(([owner, items]) => <optgroup key={owner} label={owner}>{items.map((i) => <option key={i.full} value={i.full}>{i.label}</option>)}</optgroup>)}
      </select>
    </label>
  );
}

interface Selection { anim: string; track: string; index: number }

export function TimelinePanel() {
  const { project, store, runtime } = useStudio();
  const tl = project.timeline;
  const [px, setPx] = useState(110);
  const [sel, setSel] = useState<Selection | null>(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    let raf = 0, last = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (now - last < 45) return;
      last = now;
      const rt = runtime();
      if (!rt) return;
      setTime(rt.playback.position);
      setPlaying(rt.playback.playing);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [runtime]);

  const rt = runtime();
  const width = Math.max(320, tl.duration * px);

  const seekFromEvent = (e: { clientX: number }, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const t = Math.min(tl.duration, Math.max(0, (e.clientX - r.left) / px));
    rt?.playback.seek(t);
    setTime(t);
  };
  const onRuler = (e: ReactPointerEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    seekFromEvent(e, el);
    const move = (ev: PointerEvent) => seekFromEvent(ev, el);
    const up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  };

  const ticks: number[] = [];
  const step = px >= 160 ? 0.25 : px >= 70 ? 0.5 : px >= 35 ? 1 : 2;
  for (let t = 0; t <= tl.duration + 1e-6; t += step) ticks.push(t);

  const selectedTrack: { anim: AnimLayer; track: Track } | null = (() => {
    if (!sel) return null;
    const anim = tl.layers.find((l) => l.id === sel.anim);
    const track = anim?.tracks.find((t) => t.id === sel.track);
    return anim && track ? { anim, track } : null;
  })();
  const selectedKey = selectedTrack && sel ? selectedTrack.track.keys[sel.index] : undefined;
  const range = selectedTrack ? resolveParam(selectedTrack.track.path) : undefined;

  return (
    <div className="ips-timeline">
      <div className="ips-tl-bar">
        <button type="button" className="s3-btn" onClick={() => rt?.playback.stop()} title="Stop and rewind" aria-label="Stop">⏹</button>
        <button type="button" className={`s3-btn${playing ? " on" : ""}`} onClick={() => (playing ? rt?.playback.pause() : rt?.playback.play())} aria-label={playing ? "Pause" : "Play"}>{playing ? "⏸ Pause" : "▶ Play"}</button>
        <button type="button" className={`s3-btn${rt?.playback.reversed ? " on" : ""}`} onClick={() => { if (rt) { rt.playback.reversed = !rt.playback.reversed; } }} title="Play backwards" aria-label="Reverse">⇄</button>
        <output className="ips-time">{fmtTime(time)} / {fmtTime(tl.duration)}</output>
        <Select value={tl.loop} options={[{ value: "none", label: "Play once" }, { value: "loop", label: "Loop" }, { value: "pingpong", label: "Ping-pong" }]} onChange={(v) => store.setValue("timeline.loop", v)} />
        <label className="ips-inline"><span>Length</span><input type="number" min={0.5} max={600} step={0.5} value={tl.duration} onChange={(e) => store.setValue("timeline.duration", Math.min(600, Math.max(0.5, Number(e.target.value) || 1)), "tl-duration")} /></label>
        <label className="ips-inline"><span>Zoom</span><input type="range" min={30} max={320} value={px} onChange={(e) => setPx(Number(e.target.value))} /></label>
        <button type="button" className="s3-btn" onClick={() => store.update((p) => addAnimLayer(p))}>＋ Animation layer</button>
      </div>

      <div className="ips-tl-scroll">
        <div className="ips-tl-grid" style={{ width: width + 250 }}>
          <div className="ips-tl-head"><span>Tracks</span></div>
          <div className="ips-ruler" style={{ width }} onPointerDown={onRuler} role="slider" aria-label="Playhead" aria-valuemin={0} aria-valuemax={tl.duration} aria-valuenow={Number(time.toFixed(2))}>
            {ticks.map((t) => <i key={t} style={{ left: t * px }}><b>{Number.isInteger(t) ? `${t}s` : ""}</b></i>)}
            <em className="ips-playhead" style={{ left: time * px }} />
          </div>

          {tl.layers.length === 0 && <div className="ips-tl-empty">No animation yet. Add an animation layer, then pick a parameter to animate. Or apply an animated preset.</div>}

          {tl.layers.map((anim) => (
            <div className="ips-tl-layer" key={anim.id}>
              <div className={`ips-tl-label ips-tl-layerhead${anim.enabled ? "" : " off"}`}>
                <b>{anim.name}</b>
                <TrackPicker anim={anim} />
              </div>
              <div className="ips-tl-lane ips-tl-layerlane" style={{ width }}><em className="ips-playhead" style={{ left: time * px }} /></div>
              {anim.tracks.map((track) => {
                const info = trackTitle(track.path, project);
                const def = resolveParam(track.path);
                const current = readParam(project, track.path);
                return (
                  <TrackRow key={track.id} anim={anim} track={track} label={info.label} owner={info.owner} px={px} width={width} time={time}
                    min={def?.min ?? 0} max={def?.max ?? 1} current={current}
                    selectedIndex={sel && sel.track === track.id ? sel.index : -1}
                    onSelect={(index) => setSel(index < 0 ? null : { anim: anim.id, track: track.id, index })} />
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {selectedTrack && selectedKey && sel && (
        <div className="ips-keyedit">
          <b>{trackTitle(selectedTrack.track.path, project).label}</b>
          <label className="ips-inline"><span>Time</span>
            <input type="number" min={0} step={0.05} value={Number(selectedKey.t.toFixed(3))}
              onChange={(e) => {
                const t = Math.max(0, Number(e.target.value) || 0);
                store.update((p) => updateKey(p, sel.anim, sel.track, sel.index, { t }), { key: "key-time" });
                const keys = store.project.timeline.layers.find((l) => l.id === sel.anim)?.tracks.find((tr) => tr.id === sel.track)?.keys ?? [];
                setSel({ ...sel, index: Math.max(0, keys.findIndex((k) => k.t === t)) });
              }} /></label>
          <div className="ips-keyvalue">
            <Range label="Value" value={selectedKey.v} min={range?.min ?? 0} max={range?.max ?? 1} step={range?.step ?? 0.01}
              onChange={(v) => store.update((p) => updateKey(p, sel.anim, sel.track, sel.index, { v }), { key: `keyv:${sel.track}:${sel.index}` })} />
          </div>
          <Select label="Easing to next" value={selectedKey.ease} options={EASING_NAMES.map((e) => ({ value: e, label: titleCase(e) }))}
            onChange={(ease: EasingName) => store.update((p) => updateKey(p, sel.anim, sel.track, sel.index, { ease }))} />
          <button type="button" className="s3-btn danger" onClick={() => { store.update((p) => deleteKey(p, sel.anim, sel.track, sel.index)); setSel(null); }}>Delete key</button>
        </div>
      )}
    </div>
  );
}

interface RowProps {
  anim: AnimLayer; track: Track; label: string; owner: string; px: number; width: number; time: number; min: number; max: number; current: number | undefined;
  selectedIndex: number; onSelect: (index: number) => void;
}

function TrackRow({ anim, track, label, owner, px, width, time, min, max, current, selectedIndex, onSelect }: RowProps) {
  const { store, runtime } = useStudio();
  const span = max - min || 1;
  const yOf = (v: number) => 1 - Math.min(1, Math.max(0, (v - min) / span));
  const end = Math.max(anim.duration, track.keys[track.keys.length - 1]?.t ?? 0);

  const curve = useMemo(() => {
    if (track.keys.length < 2) return "";
    const n = 90, pts: string[] = [];
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * end;
      const v = evaluateKeys(track.keys, t) ?? 0;
      pts.push(`${(t * px).toFixed(1)},${(yOf(v) * 22 + 3).toFixed(1)}`);
    }
    return pts.join(" ");
  }, [track.keys, px, min, max, end]);

  const startDrag = (e: ReactPointerEvent<HTMLButtonElement>, index: number) => {
    e.stopPropagation();
    onSelect(index);
    const lane = e.currentTarget.parentElement as HTMLElement;
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    let cur = index;
    const move = (ev: PointerEvent) => {
      const r = lane.getBoundingClientRect();
      const t = Math.max(0, Math.round(((ev.clientX - r.left) / px) * 100) / 100);
      store.update((p) => updateKey(p, anim.id, track.id, cur, { t }), { key: `keydrag:${track.id}` });
      const keys = store.project.timeline.layers.find((l) => l.id === anim.id)?.tracks.find((tr) => tr.id === track.id)?.keys ?? [];
      const idx = keys.findIndex((k) => k.t === t);
      if (idx >= 0 && idx !== cur) { cur = idx; onSelect(idx); }
    };
    const up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); store.breakCoalescing(); };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  };

  const addAt = (t: number, v: number) => {
    store.update((p) => addKey(p, anim.id, track.id, t, v));
    const keys = store.project.timeline.layers.find((l) => l.id === anim.id)?.tracks.find((tr) => tr.id === track.id)?.keys ?? [];
    const idx = keys.findIndex((k) => Math.abs(k.t - t) < 1 / 120);
    if (idx >= 0) onSelect(idx);
  };

  return (
    <>
      <div className={`ips-tl-label${track.enabled ? "" : " off"}`}>
        <input type="checkbox" checked={track.enabled} onChange={(e) => store.update((p) => setTrackEnabled(p, anim.id, track.id, e.target.checked))} aria-label={`Enable ${label}`} />
        <span title={`${label} · ${owner}`}><b>{label}</b><small>{owner}</small></span>
        <button type="button" className="s3-x" title="Add a key at the playhead holding the parameter's current value" aria-label="Add key at playhead"
          onClick={() => addAt(runtime()?.playback.position ?? time, current ?? 0)}>◆＋</button>
        <button type="button" className="s3-x" onClick={() => store.update((p) => removeTrack(p, anim.id, track.id))} aria-label={`Remove ${label} track`}>×</button>
      </div>
      <div className={`ips-tl-lane${track.enabled ? "" : " off"}`} style={{ width }}
        onDoubleClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const t = Math.max(0, Math.round(((e.clientX - r.left) / px) * 100) / 100);
          addAt(t, evaluateKeys(track.keys, t) ?? current ?? 0);
        }}>
        <svg className="ips-curve" width={width} height={28} aria-hidden="true"><polyline points={curve} fill="none" /></svg>
        {track.keys.map((k, i) => (
          <button key={i} type="button" className={`ips-key${i === selectedIndex ? " on" : ""}`} style={{ left: k.t * px }} aria-label={`Key at ${fmtTime(k.t)}`}
            onPointerDown={(e) => startDrag(e, i)} />
        ))}
        <em className="ips-playhead" style={{ left: time * px }} />
      </div>
    </>
  );
}

