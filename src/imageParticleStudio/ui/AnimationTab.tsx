import { LOOP_OPTIONS } from "./options";
import { TRIGGER_ACTIONS, TRIGGER_EVENTS } from "../core/types";
import type { TriggerAction, TriggerEvent } from "../core/types";
import { addAnimLayer, addTrigger, exportAnimation, importAnimation, removeAnimLayer, removeTrigger, updateAnimLayer, updateTrigger } from "../state/operations";
import { downloadText } from "../export/capture";
import { safeFileName } from "../export/safeName";
import { Collapsible, FileButton, Range, Section, Select, TextField, Toggle } from "./controls";
import { useStudio } from "./context";

const EVENT_LABEL: Record<TriggerEvent, string> = { load: "When the page loads", pointerdown: "On pointer down / tap", pointerup: "On pointer up", pointerenter: "When the pointer enters", pointerleave: "When the pointer leaves" };
const ACTION_LABEL: Record<TriggerAction, string> = {
  play: "Play timeline", pause: "Pause timeline", toggle: "Toggle play / pause", restart: "Restart from 0", reverse: "Reverse direction", playLayer: "Play an animation layer", stopLayer: "Stop an animation layer",
};

export function AnimationTab() {
  const { project, store, notify } = useStudio();
  const tl = project.timeline;
  return (
    <>
      <Section title="Timeline">
        <Range label="Length (s)" value={tl.duration} min={0.5} max={120} step={0.5} onChange={(v) => store.setValue("timeline.duration", v)} />
        <Range label="Playback speed" value={tl.speed} min={0.05} max={4} step={0.05} onChange={(v) => store.setValue("timeline.speed", v)} />
        <Select label="When it ends" value={tl.loop} options={LOOP_OPTIONS} onChange={(v) => store.setValue("timeline.loop", v)} />
        <Toggle label="Play automatically" value={tl.autoplay} onChange={(v) => store.setValue("timeline.autoplay", v)} hint="Starts when the editor or the exported page loads" />
        <p className="s3-hint">Keyframe any slider: pick a parameter in the timeline below, move the playhead, change the value in the inspector and press ◆＋ on the track. Double-click a lane to add a key there.</p>
      </Section>

      <Section title="Animation layers" right={<button type="button" className="s3-btn" onClick={() => store.update((p) => addAnimLayer(p))}>＋ Add</button>}>
        {tl.layers.length === 0 && <p className="s3-hint">Animation layers run side by side and blend by weight, so you can combine a camera orbit with a reveal and a pulse.</p>}
        {tl.layers.map((a) => (
          <Collapsible key={a.id} title={<><b>{a.name}</b> <small>{a.tracks.length} tracks{a.enabled ? "" : " · off"}</small></>}
            right={<span className="ips-asset-actions" onClick={(e) => e.preventDefault()}><button type="button" className="s3-x" onClick={() => store.update((p) => removeAnimLayer(p, a.id))} aria-label="Delete animation layer">×</button></span>}>
            <TextField label="Name" value={a.name} onChange={(v) => store.update((p) => updateAnimLayer(p, a.id, { name: v }), { key: `an:${a.id}` })} />
            <Toggle label="Enabled" value={a.enabled} onChange={(v) => store.update((p) => updateAnimLayer(p, a.id, { enabled: v }))} />
            <Range label="Weight" value={a.weight} min={0} max={1} step={0.01} onChange={(v) => store.update((p) => updateAnimLayer(p, a.id, { weight: v }), { key: `aw:${a.id}` })} />
            <Select label="Blend" value={a.blend} options={[{ value: "override", label: "Override" }, { value: "additive", label: "Additive (adds to the value)" }]} onChange={(v) => store.update((p) => updateAnimLayer(p, a.id, { blend: v }))} />
            <Range label="Length (s)" value={a.duration} min={0.1} max={120} step={0.1} onChange={(v) => store.update((p) => updateAnimLayer(p, a.id, { duration: v }), { key: `ad:${a.id}` })} />
            <Range label="Delay (s)" value={a.delay} min={0} max={30} step={0.1} onChange={(v) => store.update((p) => updateAnimLayer(p, a.id, { delay: v }), { key: `al:${a.id}` })} />
            <Range label="Speed" value={a.speed} min={-4} max={4} step={0.05} onChange={(v) => store.update((p) => updateAnimLayer(p, a.id, { speed: v }), { key: `as:${a.id}` })} />
            <Select label="Loop" value={a.loop} options={LOOP_OPTIONS} onChange={(v) => store.update((p) => updateAnimLayer(p, a.id, { loop: v }))} />
            {a.loop !== "none" && <Range label="Repeats (0 = endless)" value={a.repeat} min={0} max={20} step={1} onChange={(v) => store.update((p) => updateAnimLayer(p, a.id, { repeat: v }), { key: `ar:${a.id}` })} />}
            <Toggle label="Play in reverse" value={a.reverse} onChange={(v) => store.update((p) => updateAnimLayer(p, a.id, { reverse: v }))} />
          </Collapsible>
        ))}
      </Section>

      <Section title="Triggers" right={<button type="button" className="s3-btn" onClick={() => store.update((p) => addTrigger(p, { event: "pointerdown", action: "toggle", layerId: "" }))}>＋ Add</button>}>
        {tl.triggers.length === 0 && <p className="s3-hint">Triggers react to the viewer: for example “on tap → restart”, or “pointer leaves → reverse”. They also work in exported pages.</p>}
        {tl.triggers.map((t) => (
          <div className="ips-trigger" key={t.id}>
            <Select value={t.event} options={TRIGGER_EVENTS.map((e) => ({ value: e, label: EVENT_LABEL[e] }))} onChange={(v) => store.update((p) => updateTrigger(p, t.id, { event: v }))} />
            <Select value={t.action} options={TRIGGER_ACTIONS.map((a) => ({ value: a, label: ACTION_LABEL[a] }))} onChange={(v) => store.update((p) => updateTrigger(p, t.id, { action: v }))} />
            {(t.action === "playLayer" || t.action === "stopLayer") && (
              <Select value={t.layerId} options={[{ value: "", label: "Choose layer…" }, ...tl.layers.map((l) => ({ value: l.id, label: l.name }))]} onChange={(v) => store.update((p) => updateTrigger(p, t.id, { layerId: v }))} />
            )}
            <button type="button" className="s3-x" onClick={() => store.update((p) => removeTrigger(p, t.id))} aria-label="Delete trigger">×</button>
          </div>
        ))}
      </Section>

      <Section title="Animation file">
        <div className="ips-row">
          <button type="button" className="s3-btn" disabled={tl.layers.length === 0} onClick={() => downloadText(exportAnimation(project), safeFileName(`${project.name} animation`, "json"), "application/json")}>Export animation (.json)</button>
          <FileButton label="Import animation" accept="application/json,.json" onFiles={async (f) => {
            try {
              const { project: next, skipped } = importAnimation(store.project, await f[0].text());
              store.set(next);
              notify(skipped ? `Animation imported. ${skipped} track${skipped === 1 ? "" : "s"} skipped because this project has no matching layer, deformer or force.` : "Animation imported.", skipped ? "info" : "ok");
            } catch (e) { notify(e instanceof Error ? e.message : "Import failed", "error"); }
          }} />
        </div>
        <p className="s3-hint">An animation file holds the timeline only. Tracks need a matching layer, deformer or force, so they work best between projects that share layer ids (copies of the same project).</p>
      </Section>
    </>
  );
}
