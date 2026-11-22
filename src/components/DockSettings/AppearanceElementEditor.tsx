import React, { useEffect, useState } from "react";
import { Clock, Moon, Palette, RotateCcw, Sparkles, Sun } from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import type { TranslateFn } from "../../i18n/useI18n";
import type {
  DockSettings as DockSettingsType,
  ElementAppearanceConfig,
  ElementSurfaceStyle,
} from "../../types/dock";
import {
  DEFAULT_ELEMENT_APPEARANCE,
  resolveEffectiveSurface,
} from "../../utils/atelierTheme";

type ElementTabId = keyof ElementAppearanceConfig;

const CURATED_SWATCHES = [
  "#6C6396",
  "#2D94A2",
  "#B06E54",
  "#3F7D58",
  "#8A5A7B",
];

function cloneElementConfig(
  cfg?: ElementAppearanceConfig
): ElementAppearanceConfig {
  const src = cfg ?? DEFAULT_ELEMENT_APPEARANCE;
  return {
    bar: { ...src.bar },
    menus: { ...src.menus },
    widgets: { ...src.widgets },
  };
}

export const AppearanceElementEditor: React.FC<{
  settings: DockSettingsType;
  t: TranslateFn;
  onUpdate: (next: DockSettingsType) => void;
}> = ({ settings, t, onUpdate }) => {
  const studioSurface = settings.studioSurface ?? "parchment";
  const resolvedTimeline = resolveEffectiveSurface("timeline");

  const [sampling, setSampling] = useState(false);
  const [sampleError, setSampleError] = useState<string | null>(null);
  const [paletteSwatches, setPaletteSwatches] = useState<string[]>(CURATED_SWATCHES);
  const [activeEl, setActiveEl] = useState<ElementTabId>("bar");
  const [previewDark, setPreviewDark] = useState(
    () => resolveEffectiveSurface(settings.studioSurface) === "nocturne"
  );
  const [draft, setDraft] = useState<ElementAppearanceConfig>(() =>
    cloneElementConfig(settings.elementAppearance)
  );

  useEffect(() => {
    setDraft(cloneElementConfig(settings.elementAppearance));
  }, [settings.elementAppearance]);

  const savedConfig = cloneElementConfig(settings.elementAppearance);
  const isDirty =
    JSON.stringify(draft) !== JSON.stringify(savedConfig);

  const handleSampleWallpaper = async (enableMatch = false) => {
    setSampling(true);
    setSampleError(null);
    try {
      const info = await dockBridge.getWallpaperAccent();
      if (info.palette.length > 0) {
        setPaletteSwatches(info.palette);
      }
      onUpdate({
        ...settings,
        accentColor: info.accentHex,
        matchWallpaperAccent: enableMatch
          ? true
          : Boolean(settings.matchWallpaperAccent),
      });
    } catch (err) {
      setSampleError(String(err));
    } finally {
      setSampling(false);
    }
  };

  const handleToggleMatchWallpaper = (checked: boolean) => {
    if (checked) {
      void handleSampleWallpaper(true);
    } else {
      onUpdate({
        ...settings,
        matchWallpaperAccent: false,
      });
    }
  };

  const updateDraftField = (
    field: keyof ElementSurfaceStyle,
    value: number
  ) => {
    setDraft((prev) => ({
      ...prev,
      [activeEl]: {
        ...prev[activeEl],
        [field]: value,
      },
    }));
  };

  const currentStyle = draft[activeEl];
  const barStyle = draft.bar;
  const menuStyle = draft.menus;
  const widgetStyle = draft.widgets;

  return (
    <>
      <div className="vstudio-section">
        <span className="vstudio-group-label">{t("studio.windowAesthetic")}</span>
        <div className="vstudio-card-grid-4">
          <button
            type="button"
            className={`vstudio-atelier-card is-parchment ${
              studioSurface === "parchment" ? "is-selected" : ""
            }`}
            onClick={() => onUpdate({ ...settings, studioSurface: "parchment" })}
          >
            <div className="vstudio-atelier-preview is-light">
              <span className="at-p-rail" />
              <span className="at-p-body">
                <i />
                <b />
              </span>
            </div>
            <div className="vstudio-atelier-copy">
              <strong>
                <Sun size={12} /> Atelier Daylight
              </strong>
              <small>
                Warm archival paper, cream vellum &amp; muted plum ink
              </small>
            </div>
          </button>

          <button
            type="button"
            className={`vstudio-atelier-card is-nocturne ${
              studioSurface === "nocturne" ? "is-selected" : ""
            }`}
            onClick={() => onUpdate({ ...settings, studioSurface: "nocturne" })}
          >
            <div className="vstudio-atelier-preview is-dark">
              <span className="at-p-rail" />
              <span className="at-p-body">
                <i />
                <b />
              </span>
            </div>
            <div className="vstudio-atelier-copy">
              <strong>
                <Moon size={12} /> Atelier Nocturne
              </strong>
              <small>
                Matte charcoal-plum velvet, ivory ink &amp; lavender dust
              </small>
            </div>
          </button>

          <button
            type="button"
            className={`vstudio-atelier-card is-aurora ${
              studioSurface === "aurora" ? "is-selected" : ""
            }`}
            onClick={() => onUpdate({ ...settings, studioSurface: "aurora" })}
          >
            <div className="vstudio-atelier-preview is-aurora-glow">
              <span className="at-p-rail" />
              <span className="at-p-body">
                <i />
                <b />
              </span>
            </div>
            <div className="vstudio-atelier-copy">
              <strong>
                <Sparkles size={12} /> {t("studio.surface.aurora")}
              </strong>
              <small>{t("studio.surface.auroraDesc")}</small>
            </div>
          </button>

          <button
            type="button"
            className={`vstudio-atelier-card is-timeline ${
              studioSurface === "timeline" ? "is-selected" : ""
            }`}
            onClick={() => onUpdate({ ...settings, studioSurface: "timeline" })}
          >
            <div className="vstudio-atelier-preview is-timeline-split">
              <span className="at-p-rail" />
              <span className="at-p-body">
                <i />
                <b />
              </span>
            </div>
            <div className="vstudio-atelier-copy">
              <strong>
                <Clock size={12} /> {t("appearance.timelineTitle")}
              </strong>
              <small>
                {studioSurface === "timeline"
                  ? resolvedTimeline === "parchment"
                    ? t("appearance.timelineNowParchment")
                    : t("appearance.timelineNowNocturne")
                  : t("appearance.timelineDesc")}
              </small>
            </div>
          </button>
        </div>
      </div>

      <div className="vstudio-section">
        <span className="vstudio-group-label">
          {t("appearance.wallpaperHeading")}
        </span>
        <div className="vstudio-card-group">
          <div className="vstudio-row-item">
            <div className="vstudio-row-copy">
              <strong>{t("appearance.matchWallpaper")}</strong>
              <small>{t("appearance.matchWallpaperHint")}</small>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(settings.matchWallpaperAccent)}
              aria-label={t("appearance.matchWallpaper")}
              className={`vstudio-switch ${
                settings.matchWallpaperAccent ? "is-on" : ""
              }`}
              onClick={() =>
                handleToggleMatchWallpaper(!settings.matchWallpaperAccent)
              }
            >
              <span className="vstudio-switch-thumb" />
            </button>
          </div>

          <div className="vstudio-row-item is-inset">
            <div className="vstudio-swatch-row">
              {paletteSwatches.map((hex) => {
                const active =
                  settings.accentColor?.toUpperCase() === hex.toUpperCase();
                return (
                  <button
                    key={hex}
                    type="button"
                    title={hex}
                    className={`vstudio-swatch-btn ${active ? "is-selected" : ""}`}
                    style={{ background: hex }}
                    onClick={() =>
                      onUpdate({ ...settings, accentColor: hex })
                    }
                  />
                );
              })}
            </div>
            <div className="vstudio-inline-ctrls">
              <button
                type="button"
                className="vstudio-action-btn"
                disabled={sampling}
                onClick={() => void handleSampleWallpaper(false)}
              >
                <Palette size={12} />
                <span>
                  {sampling
                    ? t("appearance.samplingWallpaper")
                    : t("appearance.sampleWallpaper")}
                </span>
              </button>
              {settings.accentColor && (
                <button
                  type="button"
                  className="vstudio-action-btn"
                  onClick={() =>
                    onUpdate({
                      ...settings,
                      accentColor: null,
                      matchWallpaperAccent: false,
                    })
                  }
                >
                  <RotateCcw size={12} />
                  <span>{t("appearance.resetAccent")}</span>
                </button>
              )}
            </div>
          </div>

          {sampleError && (
            <div className="vstudio-row-item is-inset">
              <small className="vstudio-error-note">{sampleError}</small>
            </div>
          )}

          <div className="vstudio-row-item is-inset">
            <div className="vstudio-row-copy">
              <strong>
                <Sparkles size={12} style={{ marginRight: 5 }} />
                {t("appearance.reducedMotion")}
              </strong>
              <small>{t("appearance.reducedMotionHint")}</small>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(settings.reducedMotion)}
              aria-label={t("appearance.reducedMotion")}
              className={`vstudio-switch ${settings.reducedMotion ? "is-on" : ""}`}
              onClick={() =>
                onUpdate({
                  ...settings,
                  reducedMotion: !settings.reducedMotion,
                })
              }
            >
              <span className="vstudio-switch-thumb" />
            </button>
          </div>
        </div>
      </div>

      <div className="vstudio-section">
        <div className="vstudio-section-head">
          <span className="vstudio-group-label">
            {t("appearance.elementHeading")}
          </span>
          <div className="vstudio-inline-ctrls">
            {(
              [
                { id: "bar", label: t("appearance.elementBar") },
                { id: "menus", label: t("appearance.elementMenus") },
                { id: "widgets", label: t("appearance.elementWidgets") },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                className={`vstudio-choice-pill ${
                  activeEl === tab.id ? "is-selected" : ""
                }`}
                onClick={() => setActiveEl(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="vstudio-element-stage">
          <div className="vstudio-element-controls">
            <div className="vstudio-row-item">
              <div className="vstudio-row-copy">
                <strong>{t("appearance.radius")}</strong>
                <small>{currentStyle.radius}px</small>
              </div>
              <input
                type="range"
                min={0}
                max={28}
                step={1}
                value={currentStyle.radius}
                onChange={(e) =>
                  updateDraftField("radius", Number(e.target.value))
                }
              />
            </div>
            <div className="vstudio-row-item is-inset">
              <div className="vstudio-row-copy">
                <strong>{t("appearance.opacity")}</strong>
                <small>{currentStyle.opacity}%</small>
              </div>
              <input
                type="range"
                min={50}
                max={100}
                step={2}
                value={currentStyle.opacity}
                onChange={(e) =>
                  updateDraftField("opacity", Number(e.target.value))
                }
              />
            </div>
            <div className="vstudio-row-item is-inset">
              <div className="vstudio-row-copy">
                <strong>{t("appearance.shadow")}</strong>
                <small>{currentStyle.shadow}%</small>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={currentStyle.shadow}
                onChange={(e) =>
                  updateDraftField("shadow", Number(e.target.value))
                }
              />
            </div>

            <div className="vstudio-element-footer">
              <button
                type="button"
                className="vstudio-action-btn"
                onClick={() =>
                  setDraft((prev) => ({
                    ...prev,
                    [activeEl]: { ...DEFAULT_ELEMENT_APPEARANCE[activeEl] },
                  }))
                }
              >
                <RotateCcw size={12} />
                <span>{t("appearance.resetElement")}</span>
              </button>
              <div className="vstudio-inline-ctrls">
                {isDirty && (
                  <button
                    type="button"
                    className="vstudio-action-btn"
                    onClick={() => setDraft(savedConfig)}
                  >
                    {t("appearance.discardDraft")}
                  </button>
                )}
                <button
                  type="button"
                  className="vstudio-choice-pill is-selected"
                  disabled={!isDirty}
                  onClick={() =>
                    onUpdate({ ...settings, elementAppearance: draft })
                  }
                >
                  {t("appearance.applyElement")}
                </button>
              </div>
            </div>
          </div>

          <div
            className={`vstudio-element-preview ${
              previewDark ? "is-dark" : "is-light"
            }`}
          >
            <div className="vstudio-preview-top">
              <span>{t("appearance.previewLabel")}</span>
              <button
                type="button"
                className="vstudio-mini-btn"
                onClick={() => setPreviewDark((v) => !v)}
              >
                {previewDark ? <Moon size={11} /> : <Sun size={11} />}
                <span>{t("appearance.previewBackdrop")}</span>
              </button>
            </div>

            <div className="vstudio-preview-scene">
              <div
                className={`vstudio-preview-menu ${
                  activeEl === "menus" ? "is-highlighted" : ""
                }`}
                style={{
                  borderRadius: `${menuStyle.radius}px`,
                  opacity: menuStyle.opacity / 100,
                  boxShadow: `0 10px 24px rgba(10, 12, 20, ${(
                    menuStyle.shadow / 220
                  ).toFixed(2)})`,
                }}
              >
                <span />
                <span />
              </div>

              <div
                className={`vstudio-preview-bar ${
                  activeEl === "bar" ? "is-highlighted" : ""
                }`}
                style={{
                  borderRadius: `${barStyle.radius}px`,
                  opacity: barStyle.opacity / 100,
                  boxShadow: `0 10px 26px rgba(10, 12, 20, ${(
                    barStyle.shadow / 180
                  ).toFixed(2)})`,
                }}
              >
                <i className="pv-dot" />
                <i className="pv-dot" />
                <span
                  className={`vstudio-preview-widget ${
                    activeEl === "widgets" ? "is-highlighted" : ""
                  }`}
                  style={{
                    borderRadius: `${widgetStyle.radius}px`,
                    opacity: widgetStyle.opacity / 100,
                    boxShadow: `0 4px 12px rgba(10, 12, 20, ${(
                      widgetStyle.shadow / 240
                    ).toFixed(2)})`,
                  }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
};
