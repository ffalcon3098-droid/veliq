import React, { useCallback, useEffect, useState } from "react";
import {
  Check,
  Clock,
  Copy,
  FileText,
  FolderOpen,
  Mic,
  Play,
  RefreshCw,
  ShieldCheck,
  Sun,
  Trash2,
  Volume2,
  Zap,
} from "lucide-react";
import {
  dockBridge,
  type AutomationRunLog,
  type AutomationsConfig,
  type AutomationsSnapshot,
  type DetectedNoteDestinations,
} from "../../bridge/dockBridge";

interface FlowsTabProps {
  activeWorkspacePath?: string;
  onCopyText: (text: string, label: string) => void;
}

const HITL_CLI_SNIPPET =
  'dockctl approve --title "Deploy release?" --command "git push origin main"; if ($LASTEXITCODE -eq 0) { git push origin main }';

export const FlowsTab: React.FC<FlowsTabProps> = ({ activeWorkspacePath, onCopyText }) => {
  const [snap, setSnap] = useState<AutomationsSnapshot | null>(null);
  const [noteDests, setNoteDests] = useState<DetectedNoteDestinations | null>(null);
  const [busyFlow, setBusyFlow] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedCli, setCopiedCli] = useState(false);

  const load = useCallback(async () => {
    try {
      const next = await dockBridge.getAutomationsSnapshot();
      setSnap(next);
    } catch (err) {
      setErrorMsg(String(err));
    }
  }, []);

  useEffect(() => {
    void load();
    void dockBridge
      .detectNoteDestinations()
      .then(setNoteDests)
      .catch(() => {});
    const id = window.setInterval(() => {
      void load();
    }, 3500);
    return () => window.clearInterval(id);
  }, [load]);

  const pickNotesDir = async () => {
    try {
      const picked = await dockBridge.pickLayoutPaths("folder");
      if (!picked || picked.length === 0) return;
      await saveConfig((c) => ({
        ...c,
        voiceToTasks: { ...c.voiceToTasks, notesDir: picked[0] },
      }));
    } catch (err) {
      setErrorMsg(String(err));
    }
  };

  const saveConfig = async (updater: (cfg: AutomationsConfig) => AutomationsConfig) => {
    if (!snap) return;
    setErrorMsg(null);
    try {
      const updated = await dockBridge.updateAutomationsConfig(updater(snap.config));
      setSnap(updated);
    } catch (err) {
      setErrorMsg(String(err));
    }
  };

  const runMorningBrief = async () => {
    setBusyFlow("morning_brief");
    setErrorMsg(null);
    try {
      await dockBridge.runMorningBriefNow(snap?.config.morningBrief.speakAloud);
      await load();
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusyFlow(null);
    }
  };

  const pickAndRunDoc = async () => {
    setErrorMsg(null);
    try {
      const picked = await dockBridge.pickLayoutPaths("file");
      if (!picked || picked.length === 0) return;
      setBusyFlow("docs_watcher");
      await dockBridge.runDocAnalysisFile(picked[0]);
      await load();
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusyFlow(null);
    }
  };

  const pickAndRunVoice = async () => {
    setErrorMsg(null);
    try {
      const picked = await dockBridge.pickLayoutPaths("file");
      if (!picked || picked.length === 0) return;
      setBusyFlow("voice_to_tasks");
      await dockBridge.runVoiceToTasksFile(picked[0]);
      await load();
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusyFlow(null);
    }
  };

  const triggerHitlTest = async () => {
    setBusyFlow("hitl_gate");
    setErrorMsg(null);
    try {
      await dockBridge.testHitlApprovalGate(
        "VELIQ Onay Testi",
        "git push origin main (dry-run)",
      );
      await load();
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusyFlow(null);
    }
  };

  const openFolder = async (folder: string) => {
    try {
      await dockBridge.openAutomationFolder(folder);
    } catch (err) {
      setErrorMsg(String(err));
    }
  };

  const copyCli = () => {
    onCopyText(HITL_CLI_SNIPPET, "dockctl approve");
    setCopiedCli(true);
    window.setTimeout(() => setCopiedCli(false), 1600);
  };

  const cfg = snap?.config;
  const runs: AutomationRunLog[] = snap?.runs ?? [];

  return (
    <div className="flows-tab">
      <div className="flows-header">
        <div>
          <span className="flows-kicker">
            <Zap size={12} /> 100% LOCAL AUTOMATIONS
          </span>
          <p className="flows-sub">
            Sıfır bulut · Project Spaces, PicoDocs, PicoVoice &amp; Dock Allow/Deny onay kapısı.
          </p>
        </div>
        <button
          type="button"
          className="settings-btn"
          onClick={() => void load()}
          title="Yenile"
        >
          <RefreshCw size={12} />
        </button>
      </div>

      {errorMsg && <div className="flows-error">{errorMsg}</div>}

      {cfg && (
        <div className="flows-cards">
          {/* #2 Morning Brief */}
          <section className="agent-dev-card flow-card">
            <div className="flow-card-top">
              <div className="flow-title-row">
                <Sun size={14} className="flow-ico is-amber" />
                <div>
                  <strong>Sabah Brifingi</strong>
                  <small>Spaces + Git + Portlar + Görevler → Özet &amp; Ses</small>
                </div>
              </div>
              <label className="flow-switch">
                <input
                  type="checkbox"
                  checked={cfg.morningBrief.enabled}
                  onChange={(e) =>
                    void saveConfig((c) => ({
                      ...c,
                      morningBrief: { ...c.morningBrief, enabled: e.target.checked },
                    }))
                  }
                />
                <span>{cfg.morningBrief.enabled ? "Aktif" : "Kapalı"}</span>
              </label>
            </div>

            <div className="flow-controls">
              <label className="flow-inline-field">
                <Clock size={11} />
                <span>Saat:</span>
                <input
                  type="time"
                  value={cfg.morningBrief.timeHhmm}
                  onChange={(e) =>
                    void saveConfig((c) => ({
                      ...c,
                      morningBrief: { ...c.morningBrief, timeHhmm: e.target.value },
                    }))
                  }
                />
              </label>
              <label className="flow-check">
                <input
                  type="checkbox"
                  checked={cfg.morningBrief.speakAloud}
                  onChange={(e) =>
                    void saveConfig((c) => ({
                      ...c,
                      morningBrief: { ...c.morningBrief, speakAloud: e.target.checked },
                    }))
                  }
                />
                <span>Sesli oku</span>
              </label>
              <label className="flow-check">
                <input
                  type="checkbox"
                  checked={cfg.morningBrief.requireApproval}
                  onChange={(e) =>
                    void saveConfig((c) => ({
                      ...c,
                      morningBrief: { ...c.morningBrief, requireApproval: e.target.checked },
                    }))
                  }
                />
                <span>Dock onayı</span>
              </label>
            </div>

            <div className="flow-actions">
              <button
                type="button"
                className="settings-btn is-selected"
                disabled={busyFlow !== null}
                onClick={() => void runMorningBrief()}
              >
                <Play size={11} />
                {busyFlow === "morning_brief" ? "Hazırlanıyor..." : "Şimdi Çalıştır"}
              </button>
              <button
                type="button"
                className="settings-btn"
                onClick={() => void openFolder(cfg.docsWatcher.outputDir)}
              >
                <FolderOpen size={11} /> Raporlar
              </button>
            </div>
          </section>

          {/* #3 Voice -> Smart Knowledge Notes & Tasks */}
          <section className="agent-dev-card flow-card">
            <div className="flow-card-top">
              <div className="flow-title-row">
                <Mic size={14} className="flow-ico is-cyan" />
                <div>
                  <strong>Sesli Not → Akıllı Not &amp; Görevler</strong>
                  <small>
                    Whisper deşifre → LLM konu/başlık analizi → Obsidian / OneNote / MD + Görevler
                  </small>
                </div>
              </div>
              <label className="flow-switch">
                <input
                  type="checkbox"
                  checked={cfg.voiceToTasks.enabled}
                  onChange={(e) =>
                    void saveConfig((c) => ({
                      ...c,
                      voiceToTasks: {
                        ...c.voiceToTasks,
                        enabled: e.target.checked,
                        targetWorkspace:
                          c.voiceToTasks.targetWorkspace || activeWorkspacePath || "",
                      },
                    }))
                  }
                />
                <span>{cfg.voiceToTasks.enabled ? "İzliyor" : "Kapalı"}</span>
              </label>
            </div>

            <div className="flow-dest-row">
              {(
                [
                  { id: "obsidian", label: "Obsidian Vault" },
                  { id: "markdown", label: "Markdown (.md)" },
                  { id: "onenote", label: "OneNote" },
                  { id: "dock", label: "Sadece Dock" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`settings-btn ${
                    cfg.voiceToTasks.noteDestination === opt.id ? "is-selected" : ""
                  }`}
                  onClick={() =>
                    void saveConfig((c) => ({
                      ...c,
                      voiceToTasks: { ...c.voiceToTasks, noteDestination: opt.id },
                    }))
                  }
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {noteDests && noteDests.obsidianVaults.length > 0 && (
              <div className="flow-vault-chips">
                <span>Bulunan Obsidian Vault:</span>
                {noteDests.obsidianVaults.map((v) => (
                  <button
                    key={v.path}
                    type="button"
                    className={`settings-btn ${
                      cfg.voiceToTasks.notesDir === v.path ? "is-selected" : ""
                    }`}
                    onClick={() =>
                      void saveConfig((c) => ({
                        ...c,
                        voiceToTasks: {
                          ...c.voiceToTasks,
                          noteDestination: "obsidian",
                          notesDir: v.path,
                        },
                      }))
                    }
                  >
                    {v.name}
                  </button>
                ))}
              </div>
            )}

            <div className="flow-path-pill" title={cfg.voiceToTasks.watchDir}>
              <span>Ses klasörü:</span>
              <code>{cfg.voiceToTasks.watchDir}</code>
            </div>

            {cfg.voiceToTasks.noteDestination !== "dock" && (
              <div className="flow-path-pill" title={cfg.voiceToTasks.notesDir}>
                <span>Not hedefi:</span>
                <code>{cfg.voiceToTasks.notesDir || noteDests?.defaultNotesDir}</code>
              </div>
            )}

            <div className="flow-controls">
              <label className="flow-check">
                <input
                  type="checkbox"
                  checked={cfg.voiceToTasks.requireApproval}
                  onChange={(e) =>
                    void saveConfig((c) => ({
                      ...c,
                      voiceToTasks: { ...c.voiceToTasks, requireApproval: e.target.checked },
                    }))
                  }
                />
                <span>Kaydederken dock onayı iste</span>
              </label>
              {cfg.voiceToTasks.noteDestination !== "onenote" && (
                <label className="flow-check">
                  <input
                    type="checkbox"
                    checked={Boolean(cfg.voiceToTasks.alsoSyncOnenote)}
                    onChange={(e) =>
                      void saveConfig((c) => ({
                        ...c,
                        voiceToTasks: {
                          ...c.voiceToTasks,
                          alsoSyncOnenote: e.target.checked,
                        },
                      }))
                    }
                  />
                  <span>OneNote&apos;a da aktar</span>
                </label>
              )}
            </div>

            <div className="flow-actions">
              <button
                type="button"
                className="settings-btn is-selected"
                disabled={busyFlow !== null}
                onClick={() => void pickAndRunVoice()}
              >
                <Play size={11} />
                {busyFlow === "voice_to_tasks" ? "Analiz Ediliyor..." : "Ses Dosyası Analiz Et"}
              </button>
              <button
                type="button"
                className="settings-btn"
                onClick={() => void pickNotesDir()}
              >
                <FolderOpen size={11} /> Vault / Hedef Seç
              </button>
              <button
                type="button"
                className="settings-btn"
                onClick={() => void openFolder(cfg.voiceToTasks.notesDir || cfg.voiceToTasks.watchDir)}
              >
                <FolderOpen size={11} /> Notlar
              </button>
            </div>
          </section>

          {/* #1 Watch-Folder Docs Analyzer */}
          <section className="agent-dev-card flow-card">
            <div className="flow-card-top">
              <div className="flow-title-row">
                <FileText size={14} className="flow-ico is-violet" />
                <div>
                  <strong>Klasöre Bırak → Belge Analizi</strong>
                  <small>PDF / DOCX / MD bırak → PicoDocs + LLM raporu (.md)</small>
                </div>
              </div>
              <label className="flow-switch">
                <input
                  type="checkbox"
                  checked={cfg.docsWatcher.enabled}
                  onChange={(e) =>
                    void saveConfig((c) => ({
                      ...c,
                      docsWatcher: { ...c.docsWatcher, enabled: e.target.checked },
                    }))
                  }
                />
                <span>{cfg.docsWatcher.enabled ? "İzliyor" : "Kapalı"}</span>
              </label>
            </div>

            <div className="flow-path-pill" title={cfg.docsWatcher.watchDir}>
              <span>İzlenen klasör:</span>
              <code>{cfg.docsWatcher.watchDir}</code>
            </div>

            <div className="flow-controls">
              <label className="flow-check">
                <input
                  type="checkbox"
                  checked={cfg.docsWatcher.requireApproval}
                  onChange={(e) =>
                    void saveConfig((c) => ({
                      ...c,
                      docsWatcher: { ...c.docsWatcher, requireApproval: e.target.checked },
                    }))
                  }
                />
                <span>Analiz öncesi dock onayı iste</span>
              </label>
            </div>

            <div className="flow-actions">
              <button
                type="button"
                className="settings-btn is-selected"
                disabled={busyFlow !== null}
                onClick={() => void pickAndRunDoc()}
              >
                <Play size={11} />
                {busyFlow === "docs_watcher" ? "Analiz ediliyor..." : "Belge Seç & Analiz Et"}
              </button>
              <button
                type="button"
                className="settings-btn"
                onClick={() => void openFolder(cfg.docsWatcher.watchDir)}
              >
                <FolderOpen size={11} /> Inbox
              </button>
              <button
                type="button"
                className="settings-btn"
                onClick={() => void openFolder(cfg.docsWatcher.outputDir)}
              >
                <FolderOpen size={11} /> Raporlar
              </button>
            </div>
          </section>

          {/* #4 Human-in-the-Loop Dock Approval Gate */}
          <section className="agent-dev-card flow-card">
            <div className="flow-card-top">
              <div className="flow-title-row">
                <ShieldCheck size={14} className="flow-ico is-emerald" />
                <div>
                  <strong>İnsan Onaylı Otomasyon Kapısı</strong>
                  <small>Herhangi bir scriptten dock &amp; telefon Allow/Deny onayı iste</small>
                </div>
              </div>
              <span className="flow-badge-cli">dockctl approve</span>
            </div>

            <div className="flow-cli-snippet">
              <code>{HITL_CLI_SNIPPET}</code>
              <button type="button" className="settings-btn" onClick={copyCli}>
                {copiedCli ? <Check size={11} /> : <Copy size={11} />}
                {copiedCli ? "Kopyalandı" : "Kopyala"}
              </button>
            </div>

            <div className="flow-actions">
              <button
                type="button"
                className="settings-btn is-selected"
                disabled={busyFlow !== null}
                onClick={() => void triggerHitlTest()}
              >
                <ShieldCheck size={11} />
                {busyFlow === "hitl_gate" ? "Dock'ta onay bekleniyor..." : "Canlı Onay Testi Gönder"}
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Run History */}
      <div className="flows-runs-wrap">
        <div className="flows-runs-head">
          <span>SON ÇALIŞTIRMALAR ({runs.length})</span>
          {runs.length > 0 && (
            <button
              type="button"
              className="settings-btn"
              onClick={async () => {
                const next = await dockBridge.clearAutomationRuns();
                setSnap(next);
              }}
            >
              <Trash2 size={11} /> Temizle
            </button>
          )}
        </div>

        {runs.length === 0 ? (
          <div className="flows-empty">
            Henüz otomasyon çalışmadı. Yukarıdan bir akışı aktifleştirin veya “Şimdi Çalıştır”a tıklayın.
          </div>
        ) : (
          <div className="flows-runs-list">
            {runs.slice(0, 10).map((run) => (
              <div key={run.id} className={`flow-run-item is-${run.status}`}>
                <div className="flow-run-top">
                  <strong>{run.title}</strong>
                  <span className={`flow-status-pill is-${run.status}`}>{run.status}</span>
                </div>
                <p className="flow-run-summary">{run.summary}</p>
                <div className="flow-run-meta">
                  {run.outputPath && (
                    <button
                      type="button"
                      className="settings-btn"
                      onClick={() => void openFolder(run.outputPath!)}
                    >
                      <FolderOpen size={11} /> Raporu Aç
                    </button>
                  )}
                  {run.audioUrl && (
                    <audio controls src={run.audioUrl} className="flow-audio-player">
                      <Volume2 size={11} />
                    </audio>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
