import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Bot,
  Command,
  Cpu,
  FileText,
  Flame,
  Keyboard,
  LayoutGrid,
  Palette,
  Power,
  Search,
  Settings,
  Sparkles,
  Terminal,
  Zap,
} from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import {
  THEME_PRESETS,
  applyThemePresetToSettings,
  detectActiveThemePreset,
} from "../../themes/themePresets";
import type { DockSettings, WorkLayout } from "../../types/dock";

interface OmniCommandPaletteProps {
  settings: DockSettings;
  onUpdateSettings: (next: DockSettings) => void;
  onToggleVibe: () => void;
  onOpenSettings: (category?: string) => void;
  onOpenCheatSheet: () => void;
  onClose: () => void;
}

interface PaletteItem {
  id: string;
  group: string;
  title: string;
  subtitle: string;
  keywords: string;
  shortcut?: string;
  swatches?: [string, string, string];
  icon: React.ReactNode;
  run: () => void | Promise<void>;
}

export const OmniCommandPalette: React.FC<OmniCommandPaletteProps> = ({
  settings,
  onUpdateSettings,
  onToggleVibe,
  onOpenSettings,
  onOpenCheatSheet,
  onClose,
}) => {
  const isTr = settings.language === "tr";
  const [query, setQuery] = useState("");
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [layouts, setLayouts] = useState<WorkLayout[]>([]);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
    void dockBridge
      .listWorkLayouts()
      .then((file) => setLayouts(file.layouts ?? []))
      .catch(() => {});
  }, []);

  const activePresetId = detectActiveThemePreset(settings);

  const items = useMemo<PaletteItem[]>(() => {
    const list: PaletteItem[] = [];

    // 1. Themes (1-Click)
    for (const preset of THEME_PRESETS) {
      const isActive = activePresetId === preset.id;
      list.push({
        id: `theme:${preset.id}`,
        group: isTr ? "Temalar (Tek Tık)" : "Themes (1-Click)",
        title: `${isTr ? preset.trName : preset.name}${isActive ? (isTr ? " · Aktif" : " · Active") : ""}`,
        subtitle: isTr ? preset.trTagline : preset.tagline,
        keywords: `theme tema ${preset.id} ${preset.name} ${preset.trName} ${preset.theme}`,
        swatches: preset.swatches,
        icon: <Palette size={14} />,
        run: () => {
          onUpdateSettings(applyThemePresetToSettings(settings, preset.id));
          onClose();
        },
      });
    }

    // Terminal Sync
    list.push({
      id: "sync-terminal",
      group: isTr ? "Temalar (Tek Tık)" : "Themes (1-Click)",
      title: isTr
        ? "Windows Terminal Temasını Senkronize Et"
        : "Sync Active Theme to Windows Terminal",
      subtitle: isTr
        ? "Aktif VELIQ renk paletini Windows Terminal settings.json içine güvenli yedekle uygular"
        : "Applies matching VELIQ color palette to Windows Terminal settings.json (auto-backup)",
      keywords: "sync terminal theme color scheme omarchy windows terminal",
      icon: <Terminal size={14} />,
      run: async () => {
        try {
          const targetPreset = activePresetId ?? "pastel-chalk";
          const report = await dockBridge.syncExternalThemes(targetPreset);
          setStatusNotice(report.message);
        } catch (err) {
          setStatusNotice(String(err));
        }
      },
    });

    // 2. Local AI & Flows
    list.push(
      {
        id: "flow-morning-brief",
        group: isTr ? "Yerel AI & Flows" : "Local AI & Flows",
        title: isTr ? "Morning Brief Akışını Şimdi Çalıştır" : "Run Morning Brief Flow Now",
        subtitle: isTr
          ? "Git + açık portlar + Dock To-Do özetini yerel LLM ile üret"
          : "Summarize git repos, open ports & Dock To-Dos via local LLM",
        keywords: "flow morning brief summary ai local automation",
        icon: <Sparkles size={14} />,
        run: async () => {
          setStatusNotice(isTr ? "Morning Brief çalıştırılıyor..." : "Running Morning Brief...");
          try {
            await dockBridge.runMorningBriefNow();
            onClose();
          } catch (err) {
            setStatusNotice(String(err));
          }
        },
      },
      {
        id: "ai-wake-all",
        group: isTr ? "Yerel AI & Flows" : "Local AI & Flows",
        title: isTr ? "Yerel AI Motorlarını Uyandır" : "Wake Local AI Engines",
        subtitle: isTr
          ? "PicoCode / Ollama yerel sunucularını hazır hale getir"
          : "Warm up local PicoCode / Ollama runtimes",
        keywords: "wake start local ai ollama picocode",
        icon: <Zap size={14} />,
        run: async () => {
          await dockBridge.localAiControl("all", "start").catch(() => {});
          onClose();
        },
      },
      {
        id: "ai-sleep-vram",
        group: isTr ? "Yerel AI & Flows" : "Local AI & Flows",
        title: isTr ? "Yerel AI Uyut (VRAM Boşalt)" : "Sleep Local AI (Free VRAM)",
        subtitle: isTr
          ? "Oyun veya ağır işler için GPU VRAM'ini anında serbest bırak"
          : "Unload local AI servers to reclaim GPU VRAM",
        keywords: "sleep stop vram free gpu local ai",
        icon: <Power size={14} />,
        run: async () => {
          await dockBridge.localAiControl("all", "stop").catch(() => {});
          onClose();
        },
      },
      {
        id: "smart-note-clipboard",
        group: isTr ? "Yerel AI & Flows" : "Local AI & Flows",
        title: isTr
          ? "Panodan Akıllı Not Üret → Obsidian / Markdown"
          : "Smart Note from Clipboard → Obsidian / Markdown",
        subtitle: isTr
          ? "Panodaki ham metni yerel LLM ile analiz et, yeni başlıkla kaydet"
          : "Synthesize clipboard text with local LLM into a titled Obsidian/Markdown note",
        keywords: "smart note clipboard obsidian onenote voice transcript markdown ai",
        icon: <FileText size={14} />,
        run: async () => {
          setStatusNotice(
            isTr ? "Pano içeriği yerel LLM ile analiz ediliyor..." : "Analyzing clipboard with local LLM..."
          );
          try {
            const clip = (await navigator.clipboard.readText()).trim();
            if (!clip || clip.length < 12) {
              setStatusNotice(
                isTr
                  ? "Panoda analiz edilecek yeterli metin bulunamadı."
                  : "Clipboard does not have enough text to synthesize."
              );
              return;
            }
            const res = await dockBridge.synthesizeAndExportVoiceNote({
              transcript: clip,
              destination: "obsidian",
              language: isTr ? "tr" : "en",
              addTasks: true,
              alsoOnenote: false,
            });
            setStatusNotice(`✓ ${res.message}`);
          } catch (err) {
            setStatusNotice(String(err));
          }
        },
      },
      {
        id: "settings-local-ai",
        group: isTr ? "Yerel AI & Flows" : "Local AI & Flows",
        title: isTr ? "Yerel AI & Modeller Kurulumu" : "Open Local AI & Models Setup",
        subtitle: isTr
          ? "Tek tık Ollama kurulumu, model indirici ve ekosistem uygulamaları"
          : "1-click Ollama installer, model downloads & ecosystem apps",
        keywords: "ollama model download gguf setup local ai",
        icon: <Cpu size={14} />,
        run: () => onOpenSettings("local_ai"),
      }
    );

    // 3. Project Spaces / Work Layouts
    for (const profile of layouts.slice(0, 6)) {
      list.push({
        id: `layout:${profile.id}`,
        group: isTr ? "Çalışma Alanları (Spaces)" : "Project Spaces & Layouts",
        title: profile.name,
        subtitle: `${profile.windows.length} ${isTr ? "pencere" : "windows"} · ${profile.pinnedApps.length} ${isTr ? "sabitlenen" : "pinned"}`,
        keywords: `space layout workspace desk ${profile.name}`,
        icon: <LayoutGrid size={14} />,
        run: async () => {
          await dockBridge.applyWorkLayout(profile.id).catch(() => {});
          onClose();
        },
      });
    }

    // 4. Dock & Workspace Controls
    list.push(
      {
        id: "toggle-agent-center",
        group: isTr ? "Workspace & Sistem" : "Workspace & System",
        title: isTr ? "AI Agent Center Panelini Aç/Kapat" : "Toggle AI Agent Center",
        subtitle: isTr
          ? "Canlı ajanlar, Allow/Deny onay şeridi ve Flows"
          : "Live agents, inline Allow/Deny approvals & Flows",
        keywords: "agent center edge panel claude codex cursor",
        shortcut: "Ctrl+Alt+A",
        icon: <Bot size={14} />,
        run: async () => {
          await dockBridge.toggleAgentCenter().catch(() => {});
          onClose();
        },
      },
      {
        id: "toggle-vibe",
        group: isTr ? "Workspace & Sistem" : "Workspace & System",
        title: isTr ? "Deep Vibe Odak Modu" : "Toggle Deep Vibe Flow Mode",
        subtitle: isTr
          ? "Dikkat dağıtıcıları gizle ve odak sayacını başlat"
          : "Hide distractions and start focused coding session",
        keywords: "vibe focus deep flow timer",
        shortcut: "Ctrl+Alt+V",
        icon: <Flame size={14} />,
        run: () => {
          onToggleVibe();
          onClose();
        },
      },
      {
        id: "toggle-autohide",
        group: isTr ? "Workspace & Sistem" : "Workspace & System",
        title: settings.autoHide
          ? isTr
            ? "Akıllı Otomatik Gizlemeyi Kapat"
            : "Disable Smart Auto-Hide"
          : isTr
            ? "Akıllı Otomatik Gizlemeyi Aç"
            : "Enable Smart Auto-Hide",
        subtitle: isTr
          ? "Dock'u kenara yaklaşınca açılacak şekilde değiştir"
          : "Toggle edge-triggered dock auto-hide",
        keywords: "auto hide dock visibility edge",
        icon: <Command size={14} />,
        run: () => {
          onUpdateSettings({ ...settings, autoHide: !settings.autoHide });
          onClose();
        },
      },
      {
        id: "open-cheat-sheet",
        group: isTr ? "Workspace & Sistem" : "Workspace & System",
        title: isTr ? "Kısayol Kopya Kağıdını Göster" : "Show Master Hotkey Cheat Sheet",
        subtitle: isTr
          ? "Tüm VELIQ klavye kısayolları ve hareketleri"
          : "All VELIQ keyboard shortcuts & gestures at a glance",
        keywords: "keys hotkey shortcut cheat sheet help",
        shortcut: "Ctrl+Alt+K",
        icon: <Keyboard size={14} />,
        run: () => onOpenCheatSheet(),
      },
      {
        id: "open-settings",
        group: isTr ? "Workspace & Sistem" : "Workspace & System",
        title: isTr ? "Management Studio Ayarları" : "Open Management Studio Settings",
        subtitle: isTr
          ? "Görünüm, Widget'lar, Plugin'ler ve Yedekleme"
          : "Appearance, Widgets, Plugins & Backup",
        keywords: "settings preferences management studio config",
        icon: <Settings size={14} />,
        run: () => onOpenSettings("appearance"),
      },
      {
        id: "open-plugins-folder",
        group: isTr ? "Workspace & Sistem" : "Workspace & System",
        title: isTr ? "Özel Plugin Klasörünü Aç" : "Open Custom Dock Plugins Folder",
        subtitle: "%APPDATA%\\veliq\\plugins (AI-authorable plugin.json)",
        keywords: "plugin custom widget json folder",
        icon: <Sparkles size={14} />,
        run: async () => {
          await dockBridge.openPluginsFolder().catch(() => {});
          onClose();
        },
      }
    );

    return list;
  }, [
    activePresetId,
    isTr,
    onClose,
    onOpenCheatSheet,
    onOpenSettings,
    onToggleVibe,
    onUpdateSettings,
    settings,
    layouts,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) =>
        it.title.toLowerCase().includes(q) ||
        it.subtitle.toLowerCase().includes(q) ||
        it.keywords.toLowerCase().includes(q) ||
        it.group.toLowerCase().includes(q)
    );
  }, [items, query]);

  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  useEffect(() => {
    const activeEl = listRef.current?.querySelector(".omni-palette-row.is-selected");
    if (activeEl instanceof HTMLElement) {
      activeEl.scrollIntoView({ block: "nearest" });
    }
  }, [selectedIdx]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIdx((i) => (filtered.length === 0 ? 0 : (i + 1) % filtered.length));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIdx((i) =>
        filtered.length === 0 ? 0 : (i - 1 + filtered.length) % filtered.length
      );
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = filtered[selectedIdx];
      if (target) void target.run();
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  };

  return (
    <div
      className="omni-palette-shell"
      role="dialog"
      aria-label="VELIQ Omni Command Palette"
      onKeyDown={onKeyDown}
    >
      <div className="omni-palette-head">
        <Search size={15} className="omni-palette-search-ico" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={
            isTr
              ? "Tema, komut, Flow veya çalışma alanı ara..."
              : "Search themes, commands, Flows, or Project Spaces..."
          }
          className="omni-palette-input"
        />
        <kbd className="omni-kbd">ESC</kbd>
      </div>

      {statusNotice && <div className="omni-palette-notice">{statusNotice}</div>}

      <div className="omni-palette-list" ref={listRef}>
        {filtered.length === 0 ? (
          <div className="omni-palette-empty">
            {isTr ? "Eşleşen komut bulunamadı." : "No matching commands."}
          </div>
        ) : (
          filtered.map((item, idx) => {
            const showGroup = idx === 0 || filtered[idx - 1].group !== item.group;
            const active = idx === selectedIdx;
            return (
              <React.Fragment key={item.id}>
                {showGroup && <div className="omni-palette-group">{item.group}</div>}
                <button
                  type="button"
                  className={`omni-palette-row ${active ? "is-selected" : ""}`}
                  onMouseEnter={() => setSelectedIdx(idx)}
                  onClick={() => void item.run()}
                >
                  <span className="omni-palette-icon">{item.icon}</span>
                  <div className="omni-palette-copy">
                    <strong>{item.title}</strong>
                    <small>{item.subtitle}</small>
                  </div>
                  {item.swatches && (
                    <span className="omni-palette-swatches" aria-hidden="true">
                      <i style={{ background: item.swatches[0] }} />
                      <i style={{ background: item.swatches[1] }} />
                      <i style={{ background: item.swatches[2] }} />
                    </span>
                  )}
                  {item.shortcut && <kbd className="omni-kbd">{item.shortcut}</kbd>}
                </button>
              </React.Fragment>
            );
          })
        )}
      </div>

      <footer className="omni-palette-foot">
        <span>
          <kbd className="omni-kbd">↑↓</kbd> {isTr ? "Gezin" : "Navigate"}
        </span>
        <span>
          <kbd className="omni-kbd">↵</kbd> {isTr ? "Çalıştır" : "Run"}
        </span>
        <span>
          <kbd className="omni-kbd">Ctrl+Alt+K</kbd> {isTr ? "Kısayollar" : "Shortcuts"}
        </span>
      </footer>
    </div>
  );
};
