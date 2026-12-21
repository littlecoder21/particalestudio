export type StudioMode = "particles" | "shaders" | "designer" | "3d" | "image";

interface ModeSwitchProps {
  mode: StudioMode;
  onChange: (mode: StudioMode) => void;
}

/** Segmented control that flips between the Particle studio, 3D studio, Image studio, Shader studio and Designer. */
export default function ModeSwitch({ mode, onChange }: ModeSwitchProps) {
  return (
    <div className="mode-switch" role="tablist" aria-label="Studio mode">
      <button
        type="button"
        role="tab"
        aria-selected={mode === "particles"}
        className={mode === "particles" ? "active" : ""}
        onClick={() => onChange("particles")}
      >
        <span aria-hidden="true">✦</span>
        <b>Particles</b>
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={mode === "3d"}
        className={mode === "3d" ? "active" : ""}
        onClick={() => onChange("3d")}
      >
        <span aria-hidden="true">◉</span>
        <b>3D</b>
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={mode === "image"}
        className={mode === "image" ? "active" : ""}
        onClick={() => onChange("image")}
      >
        <span aria-hidden="true">▣</span>
        <b>Image</b>
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={mode === "shaders"}
        className={mode === "shaders" ? "active" : ""}
        onClick={() => onChange("shaders")}
      >
        <span aria-hidden="true">◐</span>
        <b>Shaders</b>
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={mode === "designer"}
        className={mode === "designer" ? "active" : ""}
        onClick={() => onChange("designer")}
      >
        <span aria-hidden="true">⌘</span>
        <b>Designer</b>
      </button>
    </div>
  );
}
