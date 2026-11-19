import { AgentCenterWindow } from "./components/AgentCenter/AgentCenterWindow";
import { DockPanelHost } from "./components/DockPanel/DockPanelHost";
import { DockShell } from "./components/DockShell/DockShell";
import { LayoutOrbit } from "./components/DockLayouts/LayoutOrbit";

export function App() {
  const panelParam = new URLSearchParams(window.location.search).get("panel");
  if (panelParam === "agent-center") {
    return <AgentCenterWindow />;
  }
  if (panelParam === "layout-orbit") {
    return <LayoutOrbit />;
  }
  if (panelParam === "1") {
    return <DockPanelHost />;
  }
  return <DockShell />;
}

export default App;
