import React, { useEffect, useState } from "react";
import { Clock, Cpu, Globe, Sparkles, Terminal, Zap } from "lucide-react";
import { dockBridge, type DockPluginState } from "../../bridge/dockBridge";

function renderPluginIcon(icon: string, accent: string) {
  const style = { color: accent };
  switch (icon) {
    case "cpu":
      return <Cpu size={13} style={style} />;
    case "globe":
      return <Globe size={13} style={style} />;
    case "terminal":
      return <Terminal size={13} style={style} />;
    case "clock":
      return <Clock size={13} style={style} />;
    case "zap":
      return <Zap size={13} style={style} />;
    default:
      return <Sparkles size={13} style={style} />;
  }
}

export const CustomPluginPills: React.FC = () => {
  const [plugins, setPlugins] = useState<DockPluginState[]>([]);

  useEffect(() => {
    let alive = true;
    const poll = () => {
      void dockBridge
        .listDockPlugins()
        .then((list) => {
          if (alive) setPlugins(list.filter((p) => p.enabled));
        })
        .catch(() => {});
    };
    poll();
    const timer = window.setInterval(poll, 15000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, []);

  if (plugins.length === 0) return null;

  return (
    <>
      {plugins.map((p) => (
        <button
          key={p.id}
          type="button"
          className={`widget-pill widget-pill-plugin ${p.online ? "" : "is-offline"}`}
          style={{ borderColor: `${p.accent}55` }}
          title={p.subtext ? `${p.name} — ${p.subtext}` : p.name}
          onClick={() => {
            if (p.clickUrl) {
              void dockBridge.launchApp(p.clickUrl);
            } else {
              void dockBridge.openPluginsFolder();
            }
          }}
        >
          {renderPluginIcon(p.icon, p.accent)}
          <span className="widget-mono-val">{p.badge}</span>
        </button>
      ))}
    </>
  );
};
