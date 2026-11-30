import React from "react";
import { Keyboard, X } from "lucide-react";
import type { AppLanguage } from "../../types/dock";

interface HotkeyCheatSheetProps {
  language: AppLanguage;
  onOpenPalette: () => void;
  onClose: () => void;
}

export const HotkeyCheatSheet: React.FC<HotkeyCheatSheetProps> = ({
  language,
  onOpenPalette,
  onClose,
}) => {
  const isTr = language === "tr";

  const columns: ReadonlyArray<{
    title: string;
    rows: ReadonlyArray<{ keys: string; desc: string }>;
  }> = [
    {
      title: isTr ? "Global Komutlar" : "Global Commands",
      rows: [
        {
          keys: "Ctrl + Alt + Space",
          desc: isTr ? "Omni Komut Paleti (Tema, Flow, AI)" : "Omni Command Palette (Themes, Flows, AI)",
        },
        {
          keys: "Ctrl + Alt + K",
          desc: isTr ? "Bu Kısayol Kopya Kağıdı" : "Toggle Master Hotkey Cheat Sheet",
        },
        {
          keys: "Ctrl + Alt + A",
          desc: isTr ? "AI Agent Center Kenar Paneli" : "Toggle AI Agent Center Edge Panel",
        },
        {
          keys: "Ctrl + Alt + V",
          desc: isTr ? "Deep Vibe Odak Modu" : "Toggle Deep Vibe Flow Mode",
        },
        {
          keys: "Ctrl + Alt + L",
          desc: isTr ? "Orbital Work Layouts (Spaces)" : "Open Orbital Work Layouts (Spaces)",
        },
      ],
    },
    {
      title: isTr ? "Dock & Pencere Akışı" : "Dock & Window Flow",
      rows: [
        {
          keys: "Esc",
          desc: isTr ? "Açık panel / palet / ayarları kapat" : "Dismiss active panel, palette or studio",
        },
        {
          keys: isTr ? "Sağ Tık (Dock)" : "Right-Click (Dock)",
          desc: isTr ? "Hızlı ayarlar, düzenleme & palet" : "Quick Settings, Edit Dock & Palette",
        },
        {
          keys: isTr ? "Sürükle → İkon Üstü" : "Drag → Over Icon",
          desc: isTr ? "Uygulama klasörü (App Folder) oluştur" : "Create an App Folder automatically",
        },
        {
          keys: isTr ? "Tekerlek (Macro Ring)" : "Scroll (Macro Ring)",
          desc: isTr ? "0–8 slotları arasında geçiş yap" : "Cycle orbital Macro Ring slots 0–8",
        },
        {
          keys: isTr ? "Hover (Uygulama)" : "Hover (Running App)",
          desc: isTr ? "Canlı pencere önizleme & kapatma" : "Live window preview & quick close",
        },
      ],
    },
    {
      title: isTr ? "AI, CLI & Plugin" : "AI, CLI & Plugins",
      rows: [
        {
          keys: "dockctl status",
          desc: isTr ? "Aktif ajan ve onay kuyruğu durumu" : "Live agent sessions & approval queue",
        },
        {
          keys: "dockctl approve",
          desc: isTr ? "Onay iste (Allow/Deny bekle)" : "Blocking HITL Allow/Deny gate",
        },
        {
          keys: "Pico AI Pill",
          desc: isTr ? "Özetle, Çevir, Kod İncele (100% yerel)" : "Summarize, Translate, Review (100% local)",
        },
        {
          keys: "plugins/*/plugin.json",
          desc: isTr ? "AI-üretilebilir özel Dock widget'ı" : "Drop-in AI-authored custom Dock pill",
        },
      ],
    },
  ];

  return (
    <div className="cheatsheet-shell" role="dialog" aria-label="VELIQ Keyboard Shortcuts">
      <header className="cheatsheet-head">
        <div className="cheatsheet-title">
          <Keyboard size={16} />
          <div>
            <strong>{isTr ? "veliq. Kısayol Kopya Kağıdı" : "veliq. Master Hotkey Cheat Sheet"}</strong>
            <small>
              {isTr
                ? "Klavye-öncelikli hızlı masaüstü kontrolü · Ctrl+Alt+K ile anında aç/kapat"
                : "Keyboard-first desktop cockpit · press Ctrl+Alt+K anytime"}
            </small>
          </div>
        </div>
        <div className="cheatsheet-actions">
          <button type="button" className="vstudio-action-btn" onClick={onOpenPalette}>
            {isTr ? "Komut Paleti" : "Command Palette"}
          </button>
          <button
            type="button"
            className="vstudio-win-btn is-close"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={14} />
          </button>
        </div>
      </header>

      <div className="cheatsheet-grid">
        {columns.map((col) => (
          <section key={col.title} className="cheatsheet-col">
            <h3>{col.title}</h3>
            <div className="cheatsheet-rows">
              {col.rows.map((r) => (
                <div key={r.keys} className="cheatsheet-row">
                  <kbd className="omni-kbd">{r.keys}</kbd>
                  <span>{r.desc}</span>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
};
