import { DockPanelHost } from "./components/DockPanel/DockPanelHost";
import { DockShell } from "./components/DockShell/DockShell";

export function App() {
  const isPanel = new URLSearchParams(window.location.search).get("panel") === "1";
  return isPanel ? <DockPanelHost /> : <DockShell />;
}

export default App;
