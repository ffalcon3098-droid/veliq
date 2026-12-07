import React, { Suspense } from "react";

const TopBarShell = React.lazy(() =>
  import("./components/TopBar/TopBarShell").then((m) => ({
    default: m.TopBarShell,
  }))
);
const DockShell = React.lazy(() =>
  import("./components/DockShell/DockShell").then((m) => ({
    default: m.DockShell,
  }))
);
const DockPanelHost = React.lazy(() =>
  import("./components/DockPanel/DockPanelHost").then((m) => ({
    default: m.DockPanelHost,
  }))
);
const AgentCenterWindow = React.lazy(() =>
  import("./components/AgentCenter/AgentCenterWindow").then((m) => ({
    default: m.AgentCenterWindow,
  }))
);
const DesktopHudWindow = React.lazy(() =>
  import("./components/VeliqOS/DesktopHudWindow").then((m) => ({
    default: m.DesktopHudWindow,
  }))
);
const VeliqFilesStandalone = React.lazy(() =>
  import("./components/VeliqOS/VeliqFilesWindow").then((m) => ({
    default: m.VeliqFilesStandalone,
  }))
);
const SwayOsdWindow = React.lazy(() =>
  import("./components/VeliqOS/SwayOsdWindow").then((m) => ({
    default: m.SwayOsdWindow,
  }))
);

export function App() {
  const panelParam = new URLSearchParams(window.location.search).get("panel");

  return (
    <Suspense fallback={null}>
      {panelParam === "topbar" ? (
        <TopBarShell />
      ) : panelParam === "desktop-hud" ? (
        <DesktopHudWindow />
      ) : panelParam === "veliq-files" ? (
        <VeliqFilesStandalone />
      ) : panelParam === "sway-osd" ? (
        <SwayOsdWindow />
      ) : panelParam === "agent-center" ? (
        <AgentCenterWindow />
      ) : panelParam === "1" ? (
        <DockPanelHost />
      ) : (
        <DockShell />
      )}
    </Suspense>
  );
}

export default App;
