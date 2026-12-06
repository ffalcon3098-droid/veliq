import React, { useMemo, useRef, useState } from "react";
import {
  Check,
  Copy,
  FolderOpen,
  Image as ImageIcon,
  Palette,
  Save,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import type { CommunityThemeManifest } from "../../types/dock";
import "./veliq-os.css";

export type WallpaperStyleId =
  | "aurora"
  | "ridges"
  | "waves"
  | "orbital"
  | "dunes"
  | "sakura"
  | "minimal";

export const WALLPAPER_STYLES: ReadonlyArray<{
  id: WallpaperStyleId;
  label: string;
  trLabel: string;
}> = [
  { id: "aurora", label: "Aurora", trLabel: "Aurora" },
  { id: "ridges", label: "Ridges", trLabel: "Dağlar" },
  { id: "waves", label: "Waves", trLabel: "Dalgalar" },
  { id: "orbital", label: "Orbital", trLabel: "Yörünge" },
  { id: "dunes", label: "Dunes", trLabel: "Kumullar" },
  { id: "sakura", label: "Sakura", trLabel: "Sakura" },
  { id: "minimal", label: "Minimal", trLabel: "Minimal" },
];

function normalizeHex6(hex: string, fallback = "#7AA2F7"): string {
  const c = hex.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{6}$/.test(c)) return `#${c.toUpperCase()}`;
  if (/^[0-9a-fA-F]{3}$/.test(c)) {
    return `#${c[0]}${c[0]}${c[1]}${c[1]}${c[2]}${c[2]}`.toUpperCase();
  }
  return fallback;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = normalizeHex6(hex).slice(1);
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Rich miniature CSS wallpaper backdrop matching the Rust 2.5K procedural art style. */
export function getThemeWallpaperPreviewCss(
  bgHex: string,
  accentHex: string,
  secondaryHex: string,
  style?: string | null
): string {
  const s = (style || "aurora").toLowerCase();
  const aStrong = hexToRgba(accentHex, 0.5);
  const aMid = hexToRgba(accentHex, 0.28);
  const sStrong = hexToRgba(secondaryHex || accentHex, 0.44);
  const sMid = hexToRgba(secondaryHex || accentHex, 0.22);

  switch (s) {
    case "ridges":
      return [
        `radial-gradient(62% 58% at 52% 40%, ${aStrong} 0%, transparent 72%)`,
        `linear-gradient(172deg, transparent 52%, ${sMid} 53%, rgba(0,0,0,0.42) 66%)`,
        `linear-gradient(186deg, transparent 66%, ${aMid} 67%, rgba(0,0,0,0.62) 84%)`,
        bgHex,
      ].join(", ");
    case "waves":
      return [
        `radial-gradient(28% 34% at 72% 28%, ${sStrong} 0%, transparent 72%)`,
        `radial-gradient(95% 42% at 28% 82%, ${aStrong} 0%, transparent 64%)`,
        `linear-gradient(176deg, transparent 58%, ${aMid} 60%, rgba(0,0,0,0.58) 88%)`,
        bgHex,
      ].join(", ");
    case "orbital":
      return [
        `radial-gradient(58% 60% at 28% 36%, ${aStrong} 0%, transparent 70%)`,
        `radial-gradient(56% 58% at 76% 66%, ${sStrong} 0%, transparent 70%)`,
        `repeating-radial-gradient(circle at 50% 50%, transparent 0 18px, ${hexToRgba(accentHex, 0.16)} 18px 19px)`,
        bgHex,
      ].join(", ");
    case "dunes":
      return [
        `radial-gradient(60% 48% at 52% 32%, ${aMid} 0%, transparent 72%)`,
        `linear-gradient(174deg, transparent 54%, ${sStrong} 55%, rgba(0,0,0,0.38) 68%)`,
        `linear-gradient(184deg, transparent 70%, ${aMid} 71%, rgba(0,0,0,0.60) 92%)`,
        bgHex,
      ].join(", ");
    case "sakura":
      return [
        `radial-gradient(34% 40% at 50% 40%, ${aStrong} 0%, ${sMid} 38%, transparent 74%)`,
        `radial-gradient(10% 12% at 24% 30%, ${sStrong} 0%, transparent 80%)`,
        `radial-gradient(10% 12% at 78% 44%, ${aStrong} 0%, transparent 80%)`,
        `linear-gradient(180deg, transparent 68%, rgba(0,0,0,0.52) 100%)`,
        bgHex,
      ].join(", ");
    case "minimal":
      return [
        `radial-gradient(70% 55% at 50% 24%, ${aMid} 0%, transparent 74%)`,
        `linear-gradient(168deg, transparent 48%, ${aMid} 54%, transparent 62%)`,
        bgHex,
      ].join(", ");
    default:
      return [
        `radial-gradient(75% 44% at 32% 36%, ${aStrong} 0%, transparent 72%)`,
        `radial-gradient(72% 46% at 72% 64%, ${sStrong} 0%, transparent 72%)`,
        `linear-gradient(180deg, transparent 72%, rgba(0,0,0,0.48) 100%)`,
        bgHex,
      ].join(", ");
  }
}

interface ThemeStudioPanelProps {
  isTr: boolean;
  seedTheme?: CommunityThemeManifest | null;
  onSaved: (manifest: CommunityThemeManifest) => void;
  onClose: () => void;
}

function slugify(input: string): string {
  const trMap: Record<string, string> = {
    ç: "c",
    ğ: "g",
    ı: "i",
    İ: "i",
    ö: "o",
    ş: "s",
    ü: "u",
    Ç: "c",
    Ğ: "g",
    Ö: "o",
    Ş: "s",
    Ü: "u",
  };
  const ascii = input
    .trim()
    .replace(/[çğıİöşüÇĞÖŞÜ]/g, (ch) => trMap[ch] ?? ch)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  return (
    ascii
      .replace(/[^a-z0-9-_]+/g, "-")
      .replace(/^-+|-+$/g, "") || "my-custom-theme"
  );
}

export const ThemeStudioPanel: React.FC<ThemeStudioPanelProps> = ({
  isTr,
  seedTheme,
  onSaved,
  onClose,
}) => {
  const isEditingCustom = Boolean(seedTheme && !seedTheme.builtIn);
  const [name, setName] = useState(
    seedTheme
      ? isEditingCustom
        ? seedTheme.name
        : `${seedTheme.name} Remix`
      : isTr
        ? "Gece Ormanı"
        : "Midnight Studio"
  );
  const [author, setAuthor] = useState(
    seedTheme && !seedTheme.builtIn ? seedTheme.author : "@community"
  );
  const [badge, setBadge] = useState(seedTheme?.badge || "CUSTOM");
  const [tagline, setTagline] = useState(
    seedTheme?.tagline ||
      (isTr ? "Kişiselleştirilmiş topluluk teması" : "Custom community crafted palette")
  );
  const [bgHex, setBgHex] = useState(seedTheme?.bgHex || "#141722");
  const [bgElevatedHex, setBgElevatedHex] = useState(seedTheme?.bgElevatedHex || "#1C2130");
  const [accentHex, setAccentHex] = useState(seedTheme?.accentHex || "#6EE7B7");
  const [secondaryHex, setSecondaryHex] = useState(seedTheme?.swatches?.[2] || "#60A5FA");
  const [fgHex, setFgHex] = useState(seedTheme?.fgHex || "#ECEFF6");
  const [barRadius, setBarRadius] = useState(seedTheme?.tokens?.barRadius ?? 14);
  const [surfaceRadius, setSurfaceRadius] = useState(seedTheme?.tokens?.surfaceRadius ?? 14);
  const [opacity, setOpacity] = useState(96);
  const [wallpaperStyle, setWallpaperStyle] = useState<WallpaperStyleId>(
    (seedTheme?.wallpaperStyle as WallpaperStyleId) || "aurora"
  );
  const [wallpaperImage, setWallpaperImage] = useState(seedTheme?.wallpaperImage || "");
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [showJsonImport, setShowJsonImport] = useState(false);
  const [jsonDraft, setJsonDraft] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const themeId = useMemo(
    () => (isEditingCustom && seedTheme ? seedTheme.id : slugify(name)),
    [isEditingCustom, seedTheme, name]
  );

  const sharePayload = useMemo(() => {
    const obj: Record<string, unknown> = {
      id: themeId,
      name: name.trim() || "Custom Theme",
      author: author.trim() || "Community",
      badge: (badge.trim() || "CUSTOM").toUpperCase().slice(0, 12),
      tagline: tagline.trim(),
      bgHex: normalizeHex6(bgHex, "#141722"),
      bgElevatedHex: normalizeHex6(bgElevatedHex, "#1C2130"),
      accentHex: normalizeHex6(accentHex, "#6EE7B7"),
      secondaryHex: normalizeHex6(secondaryHex, "#60A5FA"),
      fgHex: normalizeHex6(fgHex, "#ECEFF6"),
      barRadius,
      surfaceRadius,
      opacity,
      wallpaperStyle,
    };
    if (wallpaperImage.trim()) {
      obj.wallpaperImage = wallpaperImage.trim();
    }
    return JSON.stringify(obj, null, 2);
  }, [
    themeId,
    name,
    author,
    badge,
    tagline,
    bgHex,
    bgElevatedHex,
    accentHex,
    secondaryHex,
    fgHex,
    barRadius,
    surfaceRadius,
    opacity,
    wallpaperStyle,
    wallpaperImage,
  ]);

  const previewBgCss = useMemo(
    () => getThemeWallpaperPreviewCss(bgHex, accentHex, secondaryHex, wallpaperStyle),
    [bgHex, accentHex, secondaryHex, wallpaperStyle]
  );

  const handleSave = async () => {
    setSaving(true);
    setStatusMsg(null);
    try {
      const saved = await dockBridge.importCommunityTheme(sharePayload);
      setStatusMsg(
        isTr
          ? `"${saved.name}" kaydedildi ve 2.5K duvar kağıdı uygulanıyor...`
          : `Saved "${saved.name}" and generating 2.5K wallpaper...`
      );
      onSaved(saved);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(sharePayload);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setStatusMsg(isTr ? "Panoya kopyalanamadı." : "Could not copy JSON.");
    }
  };

  const handleFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setSaving(true);
      const imported = await dockBridge.importCommunityTheme(text);
      onSaved(imported);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
      e.target.value = "";
    }
  };

  const handleImportPasted = async () => {
    if (!jsonDraft.trim()) return;
    setSaving(true);
    setStatusMsg(null);
    try {
      const imported = await dockBridge.importCommunityTheme(jsonDraft);
      setJsonDraft("");
      setShowJsonImport(false);
      onSaved(imported);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="vstudio-creator">
      <div className="vstudio-creator-head">
        <div className="vos-brand">
          <Palette size={14} style={{ color: accentHex }} />
          <span className="vos-brand-title">
            {isTr ? "TEMA STÜDYOSU" : "THEME STUDIO"}
          </span>
          <span className="vos-brand-pill">{themeId}</span>
        </div>
        <div style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,.veliq-theme.json"
            style={{ display: "none" }}
            onChange={(e) => void handleFilePicked(e)}
          />
          <button
            type="button"
            className="vos-icon-btn"
            onClick={() => fileInputRef.current?.click()}
            title={isTr ? ".json tema dosyası yükle" : "Import .json theme file"}
          >
            <Upload size={11} />
            <span>{isTr ? "Dosya" : "File"}</span>
          </button>
          <button
            type="button"
            className={`vos-icon-btn ${showJsonImport ? "is-active" : ""}`}
            onClick={() => setShowJsonImport((v) => !v)}
          >
            <span>JSON</span>
          </button>
          <button
            type="button"
            className="vos-icon-btn"
            onClick={() => void dockBridge.openThemesFolder().catch(() => {})}
            title={isTr ? "Temalar klasörünü aç" : "Open themes folder"}
          >
            <FolderOpen size={11} />
          </button>
          <button type="button" className="vos-icon-btn" onClick={onClose} aria-label="Close">
            <X size={12} />
          </button>
        </div>
      </div>

      {showJsonImport && (
        <div className="vstudio-json-drop">
          <textarea
            className="q-community-textarea"
            placeholder={
              isTr
                ? 'Basit 6 satırlık veya tam tema JSON yapıştırın: {"id":"cyber-mint","name":"Cyber Mint","bgHex":"#0E1418","accentHex":"#34D399","wallpaperStyle":"aurora"}'
                : 'Paste a 6-line or full theme JSON: {"id":"cyber-mint","name":"Cyber Mint","bgHex":"#0E1418","accentHex":"#34D399","wallpaperStyle":"aurora"}'
            }
            value={jsonDraft}
            onChange={(e) => setJsonDraft(e.target.value)}
          />
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 6 }}>
            <button
              type="button"
              className="vos-icon-btn"
              onClick={() => setJsonDraft(sharePayload)}
            >
              {isTr ? "Mevcut Taslağı Doldur" : "Fill Current Draft"}
            </button>
            <button
              type="button"
              className="vos-icon-btn is-primary"
              disabled={saving || !jsonDraft.trim()}
              onClick={() => void handleImportPasted()}
            >
              {isTr ? "JSON'dan Kur" : "Install JSON"}
            </button>
          </div>
        </div>
      )}

      {/* Live Mini Desktop Preview */}
      <div className="vstudio-preview-stage" style={{ background: previewBgCss }}>
        <div
          className="vstudio-preview-topbar"
          style={{
            background: hexToRgba(bgElevatedHex, opacity / 100),
            borderBottom: `1px solid ${hexToRgba(accentHex, 0.24)}`,
            color: fgHex,
          }}
        >
          <span style={{ color: accentHex, fontWeight: 700 }}>◆ {name || "Theme"}</span>
          <span style={{ fontFamily: "var(--q-font-mono)", fontSize: 10 }}>23:15</span>
          <span style={{ color: secondaryHex, fontSize: 9.5 }}>CPU 18%</span>
        </div>

        <div
          className="vstudio-preview-card"
          style={{
            background: hexToRgba(bgElevatedHex, opacity / 100),
            border: `1px solid ${hexToRgba(accentHex, 0.28)}`,
            borderRadius: Math.min(18, surfaceRadius),
            color: fgHex,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <strong style={{ fontSize: 11 }}>{name || "Custom Theme"}</strong>
            <span
              style={{
                fontSize: 8.5,
                padding: "1px 6px",
                borderRadius: 999,
                background: hexToRgba(accentHex, 0.18),
                color: accentHex,
              }}
            >
              {(badge || "CUSTOM").toUpperCase()}
            </span>
          </div>
          <span style={{ fontSize: 9.5, opacity: 0.72 }}>{tagline || author}</span>
          <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
            <span
              style={{
                fontSize: 9,
                padding: "2px 8px",
                borderRadius: Math.min(10, barRadius),
                background: accentHex,
                color: bgHex,
                fontWeight: 700,
              }}
            >
              {isTr ? "Uygula" : "Apply"}
            </span>
            <span
              style={{
                fontSize: 9,
                padding: "2px 8px",
                borderRadius: Math.min(10, barRadius),
                background: hexToRgba(secondaryHex, 0.2),
                color: secondaryHex,
              }}
            >
              {wallpaperStyle.toUpperCase()}
            </span>
          </div>
        </div>

        <div
          className="vstudio-preview-dock"
          style={{
            background: hexToRgba(bgHex, opacity / 100),
            border: `1px solid ${hexToRgba(accentHex, 0.28)}`,
            borderRadius: Math.min(20, barRadius),
          }}
        >
          <i style={{ background: accentHex }} />
          <i style={{ background: secondaryHex }} />
          <i style={{ background: fgHex, opacity: 0.55 }} />
          <i style={{ background: fgHex, opacity: 0.35 }} />
        </div>
      </div>

      {/* Metadata fields */}
      <div className="vstudio-form-grid">
        <label className="vstudio-field">
          <span>{isTr ? "Tema Adı" : "Theme Name"}</span>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Midnight Mint"
          />
        </label>
        <label className="vstudio-field">
          <span>{isTr ? "Yapımcı" : "Author"}</span>
          <input
            type="text"
            value={author}
            onChange={(e) => setAuthor(e.target.value)}
            placeholder="@username"
          />
        </label>
        <label className="vstudio-field">
          <span>{isTr ? "Etiket" : "Badge"}</span>
          <input
            type="text"
            value={badge}
            maxLength={12}
            onChange={(e) => setBadge(e.target.value)}
            placeholder="CUSTOM"
          />
        </label>
        <label className="vstudio-field">
          <span>{isTr ? "Kısa Açıklama" : "Tagline"}</span>
          <input
            type="text"
            value={tagline}
            onChange={(e) => setTagline(e.target.value)}
            placeholder="Warm charcoal & mint"
          />
        </label>
      </div>

      {/* 5 Color Pickers */}
      <div className="vstudio-color-row">
        {(
          [
            [isTr ? "Arka Plan" : "Background", bgHex, setBgHex],
            [isTr ? "Yüzey" : "Surface", bgElevatedHex, setBgElevatedHex],
            [isTr ? "Vurgu" : "Accent", accentHex, setAccentHex],
            [isTr ? "İkincil" : "Secondary", secondaryHex, setSecondaryHex],
            [isTr ? "Metin" : "Text", fgHex, setFgHex],
          ] as const
        ).map(([lbl, val, setter]) => (
          <label key={lbl} className="vstudio-swatch-input">
            <span className="vstudio-swatch-lbl">{lbl}</span>
            <div className="vstudio-swatch-box">
              <input
                type="color"
                value={/^#[0-9a-fA-F]{6}$/.test(val) ? val : "#181825"}
                onChange={(e) => setter(e.target.value.toUpperCase())}
              />
              <input
                type="text"
                value={val}
                maxLength={7}
                onChange={(e) => setter(e.target.value)}
                className="vstudio-hex-text"
              />
            </div>
          </label>
        ))}
      </div>

      {/* Auto Wallpaper Art Style Picker */}
      <div className="vstudio-section">
        <span className="vstudio-swatch-lbl">
          <Sparkles size={10} style={{ display: "inline", marginRight: 4 }} />
          {isTr
            ? "Otomatik 2.5K Duvar Kağıdı Stili"
            : "Automatic 2.5K Wallpaper Art Style"}
        </span>
        <div className="vstudio-wp-grid">
          {WALLPAPER_STYLES.map((st) => {
            const active = wallpaperStyle === st.id;
            return (
              <button
                key={st.id}
                type="button"
                className={`vstudio-wp-tile ${active ? "is-active" : ""}`}
                onClick={() => setWallpaperStyle(st.id)}
              >
                <span
                  className="vstudio-wp-thumb"
                  style={{
                    background: getThemeWallpaperPreviewCss(
                      bgHex,
                      accentHex,
                      secondaryHex,
                      st.id
                    ),
                  }}
                />
                <span>{isTr ? st.trLabel : st.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Geometry Sliders & Optional Custom Wallpaper File */}
      <div className="vstudio-sliders-row">
        <label className="vstudio-slider">
          <div>
            <span>{isTr ? "Bar Köşe" : "Bar Radius"}</span>
            <strong>{barRadius}px</strong>
          </div>
          <input
            type="range"
            min={0}
            max={24}
            value={barRadius}
            onChange={(e) => setBarRadius(Number(e.target.value))}
          />
        </label>
        <label className="vstudio-slider">
          <div>
            <span>{isTr ? "Panel Köşe" : "Menu Radius"}</span>
            <strong>{surfaceRadius}px</strong>
          </div>
          <input
            type="range"
            min={0}
            max={24}
            value={surfaceRadius}
            onChange={(e) => setSurfaceRadius(Number(e.target.value))}
          />
        </label>
        <label className="vstudio-slider">
          <div>
            <span>{isTr ? "Opaklık" : "Opacity"}</span>
            <strong>{opacity}%</strong>
          </div>
          <input
            type="range"
            min={76}
            max={100}
            value={opacity}
            onChange={(e) => setOpacity(Number(e.target.value))}
          />
        </label>
      </div>

      <label className="vstudio-field">
        <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
          <ImageIcon size={10} />
          {isTr
            ? "Özel Duvar Kağıdı Yolu (opsiyonel — boşsa otomatik 2.5K üretilir)"
            : "Custom Wallpaper Path (optional — blank auto-generates 2.5K art)"}
        </span>
        <input
          type="text"
          value={wallpaperImage}
          onChange={(e) => setWallpaperImage(e.target.value)}
          placeholder="C:\Users\...\Pictures\wallpaper.png"
        />
      </label>

      {statusMsg && <div className="vstudio-status-note">{statusMsg}</div>}

      <div className="vstudio-creator-foot">
        <button
          type="button"
          className="vos-icon-btn"
          onClick={() => void handleCopyJson()}
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
          <span>
            {copied
              ? isTr
                ? "JSON Kopyalandı"
                : "JSON Copied"
              : isTr
                ? "Paylaşım JSON Kopyala"
                : "Copy Share JSON"}
          </span>
        </button>

        <div style={{ display: "inline-flex", gap: 6 }}>
          <button type="button" className="vos-icon-btn" onClick={onClose}>
            {isTr ? "İptal" : "Cancel"}
          </button>
          <button
            type="button"
            className="vos-icon-btn is-primary"
            disabled={saving || !name.trim()}
            onClick={() => void handleSave()}
          >
            <Save size={12} />
            <span>
              {saving
                ? isTr
                  ? "Kaydediliyor..."
                  : "Saving..."
                : isTr
                  ? "Kaydet & Uygula"
                  : "Save & Apply"}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
