import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Bot,
  Camera,
  ClipboardList,
  Coffee,
  Columns2,
  Command,
  Cpu,
  FileText,
  Flame,
  FolderOpen,
  Keyboard,
  LayoutGrid,
  Moon,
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
import type { AppGroup, DockSettings, WorkLayout } from "../../types/dock";

function evaluateSafeMath(expr: string): string | null {
  const cleaned = expr.trim().replace(/,/g, ".");
  if (!cleaned || !/^[0-9+\-*/().%\s]+$/.test(cleaned)) return null;
  if (!/[+\-*/%]/.test(cleaned)) return null;
  try {
    // Tokenized safe recursive-descent arithmetic evaluator (no eval/Function)
    let pos = 0;
    const skipWs = () => {
      while (pos < cleaned.length && cleaned[pos] === " ") pos++;
    };
    const parseExpr = (): number => {
      let val = parseTerm();
      while (true) {
        skipWs();
        const ch = cleaned[pos];
        if (ch === "+") {
          pos++;
          val += parseTerm();
        } else if (ch === "-") {
          pos++;
          val -= parseTerm();
        } else {
          break;
        }
      }
      return val;
    };
    const parseTerm = (): number => {
      let val = parseFactor();
      while (true) {
        skipWs();
        const ch = cleaned[pos];
        if (ch === "*") {
          pos++;
          val *= parseFactor();
        } else if (ch === "/") {
          pos++;
          val /= parseFactor();
        } else if (ch === "%") {
          pos++;
          val %= parseFactor();
        } else {
          break;
        }
      }
      return val;
    };
    const parseFactor = (): number => {
      skipWs();
      if (cleaned[pos] === "(") {
        pos++;
        const v = parseExpr();
        skipWs();
        if (cleaned[pos] !== ")") throw new Error("unclosed");
        pos++;
        return v;
      }
      if (cleaned[pos] === "-") {
        pos++;
        return -parseFactor();
      }
      if (cleaned[pos] === "+") {
        pos++;
        return parseFactor();
      }
      const start = pos;
      while (pos < cleaned.length && /[0-9.]/.test(cleaned[pos])) pos++;
      if (start === pos) throw new Error("nan");
      const n = Number(cleaned.slice(start, pos));
      if (!Number.isFinite(n)) throw new Error("nan");
      return n;
    };
    const result = parseExpr();
    skipWs();
    if (pos !== cleaned.length || !Number.isFinite(result)) return null;
    return Number.isInteger(result) ? String(result) : String(Number(result.toFixed(6)));
  } catch {
    return null;
  }
}

interface OmniCommandPaletteProps {
  settings: DockSettings;
  apps?: AppGroup[];
  onActivateApp?: (group: AppGroup) => void;
  onAddNote?: (text: string, body?: string, kind?: "todo" | "note") => void;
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
  apps = [],
  onActivateApp,
  onAddNote,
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

    // 0. Quick Apps (Running & Pinned)
    for (const app of apps) {
      const running = app.windows.length > 0;
      list.push({
        id: `app:${app.appKey}`,
        group: isTr ? "Uygulamalar" : "Applications",
        title: app.appName,
        subtitle: running
          ? isTr
            ? `${app.windows.length} açık pencere — odaklan`
            : `${app.windows.length} open window(s) — focus`
          : isTr
          ? "Başlat"
          : "Launch",
        keywords: `app uygulama ${app.appName} ${app.appKey}`,
        icon: <Command size={14} />,
        run: () => {
          if (onActivateApp) {
            onActivateApp(app);
          } else if (app.exePath) {
            void dockBridge.launchApp(app.exePath);
          }
          onClose();
        },
      });
    }

    // 0.5 System Actions
    list.push(
      {
        id: "sys-lock",
        group: isTr ? "Sistem" : "System",
        title: isTr ? "Ekranı Kilitle" : "Lock Screen",
        subtitle: isTr ? "Windows oturumunu hemen kilitle" : "Lock Windows workstation",
        keywords: "lock kilit screen ekran",
        icon: <Power size={14} />,
        run: async () => {
          onClose();
          await dockBridge.systemPowerAction("lock").catch(() => {});
        },
      },
      {
        id: "sys-sleep",
        group: isTr ? "Sistem" : "System",
        title: isTr ? "Uyku Modu" : "Sleep",
        subtitle: isTr ? "Bilgisayarı uyku moduna al" : "Put PC to sleep",
        keywords: "sleep uyku suspend",
        icon: <Power size={14} />,
        run: async () => {
          onClose();
          await dockBridge.systemPowerAction("sleep").catch(() => {});
        },
      },
      {
        id: "sys-downloads",
        group: isTr ? "Sistem" : "System",
        title: isTr ? "İndirilenler Klasörünü Aç" : "Open Downloads Folder",
        subtitle: isTr ? "Son indirilen dosyaları görüntüle" : "Reveal Downloads in Explorer",
        keywords: "downloads indirilenler files klasör",
        icon: <FileText size={14} />,
        run: async () => {
          onClose();
          await dockBridge.systemPowerAction("downloads").catch(() => {});
        },
      }
    );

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
          const next = applyThemePresetToSettings(settings, preset.id);
          onUpdateSettings(next);
          if (
            next.autoSyncGlobalTheme &&
            (next.syncWindowsAccent ||
              next.syncWallpaperTheme ||
              next.syncTerminalTheme ||
              next.syncEditorTheme)
          ) {
            void dockBridge
              .syncGlobalThemes(preset.id, {
                windowsAccent: Boolean(next.syncWindowsAccent),
                wallpaper: Boolean(next.syncWallpaperTheme),
                terminal: Boolean(next.syncTerminalTheme),
                editors: Boolean(next.syncEditorTheme),
                browser: Boolean(next.syncBrowserTheme),
                starship: Boolean(next.syncStarshipPrompt),
              })
              .catch(() => {});
          }
          onClose();
        },
      });
    }

    // Optional Global Theme Sync
    list.push({
      id: "sync-terminal",
      group: isTr ? "Temalar (Tek Tık)" : "Themes (1-Click)",
      title: isTr
        ? "Global Tema Senkronu (Windows · Duvar Kağıdı · Terminal · Editör)"
        : "Global Theme Sync (Windows · Wallpaper · Terminal · Editors)",
      subtitle: isTr
        ? "Aktif Quarz temasını seçili dış hedeflere yedekli uygular"
        : "Applies active Quarz palette to enabled external targets (with backup)",
      keywords: "sync global theme wallpaper terminal vscode cursor zed alacritty windows dwm omarchy",
      icon: <Terminal size={14} />,
      run: async () => {
        try {
          const targetPreset = activePresetId ?? "quarz-obsidian";
          const hasAny =
            settings.syncWindowsAccent ||
            settings.syncWallpaperTheme ||
            settings.syncTerminalTheme ||
            settings.syncEditorTheme;
          const report = await dockBridge.syncGlobalThemes(targetPreset, {
            windowsAccent: hasAny ? Boolean(settings.syncWindowsAccent) : true,
            wallpaper: hasAny ? Boolean(settings.syncWallpaperTheme) : false,
            terminal: hasAny ? Boolean(settings.syncTerminalTheme) : true,
            editors: hasAny ? Boolean(settings.syncEditorTheme) : false,
            browser: hasAny ? Boolean(settings.syncBrowserTheme) : false,
            starship: hasAny ? Boolean(settings.syncStarshipPrompt) : false,
          });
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
        id: "open-clipboard-history",
        group: isTr ? "Workspace & Sistem" : "Workspace & System",
        title: isTr ? "Pano Geçmişi (RAM-Only)" : "Open Clipboard History (RAM-Only)",
        subtitle: isTr
          ? "Son kopyalanan metinler, URL'ler, renk kodları ve sabitleme"
          : "Recent copied text, URLs, color codes & pinned snippets",
        keywords: "clipboard history pano kopya paste snippet",
        icon: <ClipboardList size={14} />,
        run: async () => {
          await dockBridge.openPanel("popover", "clipboard").catch(() => {});
        },
      },
      {
        id: "open-quick-folders",
        group: isTr ? "Workspace & Sistem" : "Workspace & System",
        title: isTr ? "Hızlı Klasörler (İndirilenler · Masaüstü · Belgeler)" : "Open Quick Folders",
        subtitle: isTr
          ? "Temalı dosya tarayıcısı ve Explorer'da gösterme"
          : "Themed quick file browser for Downloads, Desktop & Documents",
        keywords: "folder klasor downloads desktop documents files explorer",
        icon: <FolderOpen size={14} />,
        run: async () => {
          await dockBridge.openPanel("popover", "downloads").catch(() => {});
        },
      },
      {
        id: "screen-snip",
        group: isTr ? "Workspace & Sistem" : "Workspace & System",
        title: isTr ? "Ekran Alıntısı Al (Bölge Seç)" : "Capture Screen Region (Snip)",
        subtitle: isTr
          ? "Windows ekran kırpma aracını anında başlat"
          : "Launch instant Windows region screenshot capture",
        keywords: "screenshot snip ekran goruntusu capture hyprshot",
        icon: <Camera size={14} />,
        run: async () => {
          onClose();
          await dockBridge.triggerScreenSnip().catch(() => {});
        },
      },
      {
        id: "tile-left",
        group: isTr ? "Pencere Hizalama (Tiling)" : "Window Tiling",
        title: isTr ? "Aktif Pencereyi Sola Yasla (1/2)" : "Tile Active Window Left (1/2)",
        subtitle: isTr ? "6px boşluklu sol yarım ekran hizalama" : "Snap active window to left half with 6px gap",
        keywords: "tile snap left window sol pencere hyprland",
        icon: <Columns2 size={14} />,
        run: async () => {
          onClose();
          await dockBridge.tileActiveWindow("left").catch(() => {});
        },
      },
      {
        id: "tile-right",
        group: isTr ? "Pencere Hizalama (Tiling)" : "Window Tiling",
        title: isTr ? "Aktif Pencereyi Sağa Yasla (1/2)" : "Tile Active Window Right (1/2)",
        subtitle: isTr ? "6px boşluklu sağ yarım ekran hizalama" : "Snap active window to right half with 6px gap",
        keywords: "tile snap right window sag pencere hyprland",
        icon: <Columns2 size={14} />,
        run: async () => {
          onClose();
          await dockBridge.tileActiveWindow("right").catch(() => {});
        },
      },
      {
        id: "tile-center",
        group: isTr ? "Pencere Hizalama (Tiling)" : "Window Tiling",
        title: isTr ? "Aktif Pencereyi Ortala (Odak %72)" : "Center Active Window (Focus 72%)",
        subtitle: isTr ? "Kodlama ve okuma için dengeli orta çerçeve" : "Balanced centered frame for reading & coding",
        keywords: "tile center focus window orta pencere",
        icon: <Columns2 size={14} />,
        run: async () => {
          onClose();
          await dockBridge.tileActiveWindow("center").catch(() => {});
        },
      },
      {
        id: "tile-next-monitor",
        group: isTr ? "Pencere Hizalama (Tiling)" : "Window Tiling",
        title: isTr ? "Aktif Pencereyi Diğer Monitöre Taşı" : "Move Active Window to Next Monitor",
        subtitle: isTr ? "Çoklu monitörde tek tıkla ekran değiştir" : "Send active window cleanly to the next display",
        keywords: "monitor screen next display pencere tasi ekran",
        icon: <Columns2 size={14} />,
        run: async () => {
          onClose();
          await dockBridge.tileActiveWindow("next_monitor").catch(() => {});
        },
      },
      {
        id: "open-power-battery",
        group: isTr ? "Workspace & Sistem" : "Workspace & System",
        title: isTr ? "Güç, Batarya Sağlığı & Profiller" : "Power, Battery Health & Profiles",
        subtitle: isTr
          ? "Batarya sağlığı, güç planı, Kafein ve Gece Işığı"
          : "Battery health, power profiles, Caffeine & Night Light",
        keywords: "power battery health profile saver performance caffeine night light",
        icon: <Zap size={14} />,
        run: async () => {
          await dockBridge.openPanel("popover", "power").catch(() => {});
        },
      },
      {
        id: "toggle-caffeine",
        group: isTr ? "Workspace & Sistem" : "Workspace & System",
        title: isTr ? "Kafein (Ekranı Uyanık Tut) Aç/Kapat" : "Toggle Caffeine (Keep Awake)",
        subtitle: isTr
          ? "Bilgisayarın ve ekranın uyku moduna geçmesini engelle"
          : "Prevent display dimming and system sleep",
        keywords: "caffeine keep awake sleep display screen",
        icon: <Coffee size={14} />,
        run: async () => {
          const cur = await dockBridge.getPowerStatus().catch(() => null);
          const next = !(cur?.caffeineActive ?? false);
          await dockBridge.setCaffeine(next, null).catch(() => {});
          setStatusNotice(
            next
              ? isTr
                ? "Kafein açıldı (Uyanık Tut)"
                : "Caffeine enabled (Keep Awake)"
              : isTr
                ? "Kafein kapatıldı"
                : "Caffeine disabled"
          );
        },
      },
      {
        id: "toggle-night-light",
        group: isTr ? "Workspace & Sistem" : "Workspace & System",
        title: isTr ? "Gece Işığı (Renk Sıcaklığı) Aç/Kapat" : "Toggle Night Light (Color Warmth)",
        subtitle: isTr
          ? "Tüm monitörlerde mavi ışığı azalt / normale döndür"
          : "Warm or restore color temperature across all monitors",
        keywords: "night light warmth kelvin blue light redshift gamma",
        icon: <Moon size={14} />,
        run: async () => {
          const cur = await dockBridge.getPowerStatus().catch(() => null);
          const next = !(cur?.nightLightEnabled ?? false);
          const k = cur?.nightLightKelvin ?? 3800;
          await dockBridge.setNightLight(next, k).catch(() => {});
          setStatusNotice(
            next
              ? isTr
                ? `Gece Işığı açıldı (${k}K)`
                : `Night Light enabled (${k}K)`
              : isTr
                ? "Gece Işığı kapatıldı (6500K)"
                : "Night Light disabled (6500K)"
          );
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

  const calcResult = useMemo(() => evaluateSafeMath(query), [query]);

  const quickCapture = useMemo(() => {
    const raw = query.trim();
    const taskMatch = raw.match(/^(?:t|todo|görev|gorev):\s*(.+)$/i);
    if (taskMatch) return { kind: "todo" as const, text: taskMatch[1].trim() };
    const noteMatch = raw.match(/^(?:n|note|not):\s*(.+)$/i);
    if (noteMatch) return { kind: "note" as const, text: noteMatch[1].trim() };
    return null;
  }, [query]);

  const filtered = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    const base = items.filter(
      (it) =>
        it.title.toLowerCase().includes(q) ||
        it.subtitle.toLowerCase().includes(q) ||
        it.keywords.toLowerCase().includes(q) ||
        it.group.toLowerCase().includes(q)
    );
    if (quickCapture && onAddNote) {
      return [
        {
          id: "quick-capture",
          group: isTr ? "Hızlı Ekle" : "Quick Capture",
          title: `${quickCapture.kind === "todo" ? (isTr ? "Görev ekle:" : "Add task:") : (isTr ? "Not ekle:" : "Add note:")} ${quickCapture.text}`,
          subtitle: isTr ? "Enter ile hemen kaydet" : "Press Enter to save immediately",
          keywords: q,
          icon: <FileText size={14} />,
          run: () => {
            onAddNote(quickCapture.text, "", quickCapture.kind);
            onClose();
          },
        },
        ...base,
      ];
    }
    return base;
  }, [items, query, quickCapture, onAddNote, isTr, onClose]);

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
      if (calcResult && !quickCapture) {
        void navigator.clipboard?.writeText(calcResult);
        setStatusNotice(isTr ? `Kopyalandı: ${calcResult}` : `Copied: ${calcResult}`);
        window.setTimeout(() => onClose(), 450);
        return;
      }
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

      {calcResult && (
        <div className="omni-calc-banner">
          <span className="omni-calc-expr">{query.trim()} =</span>
          <span className="omni-calc-val">{calcResult}</span>
        </div>
      )}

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
