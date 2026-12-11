import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronUp,
  ExternalLink,
  Power,
  RefreshCw,
  X,
} from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import { useI18n } from "../../i18n/useI18n";
import type { TrayAppEntry } from "../../types/dock";
import "../VeliqOS/veliq-os.css";

interface SystemTrayPopoverProps {
  onClose: () => void;
}

export const SystemTrayPopover: React.FC<SystemTrayPopoverProps> = ({ onClose }) => {
  const { locale } = useI18n();
  const isTr = locale.startsWith("tr");
  const [items, setItems] = useState<TrayAppEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [confirmExe, setConfirmExe] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await dockBridge.listSystemTrayApps();
      setItems(list);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, [load]);

  const handleOpen = async (item: TrayAppEntry) => {
    try {
      await dockBridge.activateTrayApp(item.exePath, item.hwnd);
      onClose();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    }
  };

  const handleKill = async (item: TrayAppEntry) => {
    if (confirmExe !== item.exeName) {
      setConfirmExe(item.exeName);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setConfirmExe(null), 3200);
      return;
    }
    setConfirmExe(null);
    try {
      await dockBridge.killProcessByExe(item.exeName);
      setNotice(isTr ? `${item.name} kapatıldı.` : `Closed ${item.name}.`);
      window.setTimeout(() => void load(), 350);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="sm-shell sm-shell-pro tray-shell">
      <div className="sm-head sm-head-pro">
        <span className="sm-title">
          <ChevronUp size={15} style={{ color: "var(--q-accent)" }} />
          <span>{isTr ? "Sistem Tepsisi" : "System Tray"}</span>
          <span className="tray-count-pill">{items.length}</span>
        </span>
        <div className="sm-head-actions">
          <button
            type="button"
            className="sm-icon-btn"
            onClick={() => void load()}
            title={isTr ? "Yenile" : "Refresh"}
          >
            <RefreshCw size={12} />
          </button>
          <button
            type="button"
            className="sm-icon-btn"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={13} />
          </button>
        </div>
      </div>

      {/* 1-Click Native Windows 11 Hidden Icons Overflow Trigger */}
      <button
        type="button"
        className="tray-native-btn"
        onClick={() => {
          onClose();
          window.setTimeout(() => {
            void dockBridge.openWindowsTrayOverflow().catch(() => {});
          }, 60);
        }}
      >
        <ExternalLink size={13} />
        <div className="tray-native-copy">
          <strong>
            {isTr ? "Windows Gizli İkonları Aç (Win+B)" : "Open Windows Hidden Icons (Win+B)"}
          </strong>
          <small>
            {isTr
              ? "USB çıkar, VPN, Steam/NVIDIA yerel sağ tık menüleri için"
              : "For native tray right-click menus (USB eject, VPN, Steam, NVIDIA)"}
          </small>
        </div>
      </button>

      {notice && <div className="sm-kill-notice">{notice}</div>}

      <div className="tray-list">
        {loading && items.length === 0 ? (
          <div className="sm-proc-empty">
            {isTr ? "Arka plan tepsi uygulamaları taranıyor..." : "Scanning active tray apps..."}
          </div>
        ) : items.length === 0 ? (
          <div className="sm-proc-empty">
            {isTr
              ? "Arka planda çalışan kayıtlı tepsi uygulaması bulunamadı."
              : "No active background tray apps detected."}
          </div>
        ) : (
          items.map((item) => {
            const isConfirming = confirmExe === item.exeName;
            return (
              <div
                key={`${item.id}-${item.pid}`}
                className="tray-row"
                onClick={() => void handleOpen(item)}
                title={item.tooltip}
              >
                <span className="tray-icon-box">
                  {item.iconDataUrl ? (
                    <img src={item.iconDataUrl} alt="" width={18} height={18} draggable={false} />
                  ) : (
                    <em>{item.name.slice(0, 2).toUpperCase()}</em>
                  )}
                </span>
                <span className="tray-meta">
                  <strong>{item.name}</strong>
                  <small>{item.exeName}</small>
                </span>
                {item.killable && (
                  <button
                    type="button"
                    className={`sm-proc-kill ${isConfirming ? "is-confirm" : ""}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleKill(item);
                    }}
                    title={
                      isConfirming
                        ? isTr
                          ? "Kapatmak için tekrar tıkla"
                          : "Click again to quit"
                        : isTr
                          ? "Uygulamayı kapat"
                          : "Quit app"
                    }
                  >
                    {isConfirming ? <span>{isTr ? "Kapat?" : "Quit?"}</span> : <Power size={10} />}
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>

      <footer className="tray-footer-hint">
        {isTr
          ? "İpucu: Üst bardaki ^ ikonuna sağ tıklamak doğrudan Windows tepsisini açar."
          : "Tip: Right-click ^ on the Top Bar to jump straight to Windows Tray Overflow."}
      </footer>
    </div>
  );
};
