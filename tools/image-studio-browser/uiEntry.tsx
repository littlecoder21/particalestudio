/** Mounts the whole Image Particle Studio UI on its own (used by uiCheck.mts; the app itself mounts it from src/Root.tsx). */
import { createRoot } from "react-dom/client";
import ImageParticleStudio from "../../src/imageParticleStudio/ui/ImageParticleStudio";

const host = document.getElementById("root") as HTMLElement;
createRoot(host).render(<ImageParticleStudio active modeSwitch={<div className="test-mode-switch" data-testid="mode-switch">Mode switch</div>} />);
