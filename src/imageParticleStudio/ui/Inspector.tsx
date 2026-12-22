import { AnimationTab } from "./AnimationTab";
import { EmissionTab } from "./EmissionTab";
import { AppearanceTab, DeformationTab, FormationTab } from "./LookTabs";
import { CameraTab, EnvironmentTab, InteractionTab, LightingTab, PhysicsTab } from "./SceneTabs";
import { ConversionTab, SourceTab } from "./SourceTabs";
import { useStudio } from "./context";

export const TABS = [
  { id: "source", label: "Source", Body: SourceTab },
  { id: "conversion", label: "Conversion", Body: ConversionTab },
  { id: "appearance", label: "Appearance", Body: AppearanceTab },
  { id: "emission", label: "Emission", Body: EmissionTab },
  { id: "formation", label: "Formation", Body: FormationTab },
  { id: "deformation", label: "Deformation", Body: DeformationTab },
  { id: "animation", label: "Animation", Body: AnimationTab },
  { id: "physics", label: "Physics", Body: PhysicsTab },
  { id: "interaction", label: "Interaction", Body: InteractionTab },
  { id: "camera", label: "Camera", Body: CameraTab },
  { id: "lighting", label: "Lighting", Body: LightingTab },
  { id: "environment", label: "Environment", Body: EnvironmentTab },
] as const;

export function Inspector() {
  const { prefs, setPrefs } = useStudio();
  const current = TABS.find((t) => t.id === prefs.tab) ?? TABS[0];
  const Body = current.Body;
  return (
    <aside className="ips-inspector" aria-label="Properties">
      <nav className="s3-tabs" role="tablist" aria-label="Property groups">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={t.id === current.id} className={t.id === current.id ? "on" : ""} onClick={() => setPrefs({ tab: t.id })}>{t.label}</button>
        ))}
      </nav>
      <div className="ips-inspector-body s3-scroll" role="tabpanel" aria-label={current.label}>
        <Body />
      </div>
    </aside>
  );
}
