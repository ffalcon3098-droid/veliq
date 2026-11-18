import React, { useEffect, useMemo, useRef, useState } from "react";
import { LayoutGrid, Search, Settings, X } from "lucide-react";
import type { AppGroup } from "../../types/dock";

interface StartMenuProps {
  apps: AppGroup[];
  focusSearch: boolean;
  onLaunch: (exePath: string) => void;
  onOpenSettings: () => void;
  onOpenWindowsStart: () => void;
  onClose: () => void;
}

export const StartMenu: React.FC<StartMenuProps> = ({
  apps,
  focusSearch,
  onLaunch,
  onOpenSettings,
  onOpenWindowsStart,
  onClose,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (focusSearch) {
      inputRef.current?.focus();
    }
  }, [focusSearch]);

  const pinned = useMemo(
    () => apps.filter((app) => app.isPinned),
    [apps]
  );
  const source = pinned.length > 0 ? pinned : apps;
  const q = query.trim().toLowerCase();
  const shown = q
    ? source.filter((app) => app.appName.toLowerCase().includes(q))
    : source;

  const launchFirst = () => {
    const target = shown[0];
    if (target?.exePath) onLaunch(target.exePath);
  };

  return (
    <div className="start-menu" role="dialog" aria-label="Start">
      <header className="start-menu-head">
        <div>
          <div className="start-kicker">veliq</div>
          <h2 className="start-title">Start</h2>
        </div>
        <button type="button" className="settings-icon-btn" onClick={onClose} aria-label="Close">
          <X size={14} />
        </button>
      </header>

      <label className="start-search">
        <Search size={14} />
        <input
          ref={inputRef}
          value={query}
          placeholder="Search pinned apps"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") launchFirst();
          }}
        />
      </label>

      <div className="start-section-label">
        {pinned.length > 0 ? "Pinned" : "Running"}
      </div>
      {shown.length === 0 ? (
        <div className="start-empty">No matching apps</div>
      ) : (
        <div className="start-grid">
          {shown.slice(0, 12).map((app) => (
            <button
              key={app.appKey}
              type="button"
              className="start-app"
              onClick={() => app.exePath && onLaunch(app.exePath)}
            >
              {app.iconDataUrl ? (
                <img src={app.iconDataUrl} alt="" />
              ) : (
                <span className="start-app-fallback">{app.appName.slice(0, 1)}</span>
              )}
              <span>{app.appName}</span>
            </button>
          ))}
        </div>
      )}

      <div className="start-actions">
        <button type="button" className="start-action" onClick={onOpenWindowsStart}>
          <LayoutGrid size={15} />
          Windows Start
        </button>
        <button type="button" className="start-action" onClick={onOpenSettings}>
          <Settings size={15} />
          Dock settings
        </button>
      </div>
    </div>
  );
};
