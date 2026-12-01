import React, { useMemo, useState } from "react";
import { Copy, Plug, Plus, QrCode, Smartphone, Trash2 } from "lucide-react";
import { dockBridge } from "../../bridge/dockBridge";
import type {
  AgentCenterSnapshot,
  AuditLogEntry,
  CompanionDeviceInfo,
  CompanionHostStatus,
  DeviceRole,
  DockSettings,
  MacroExecResult,
  MacroTileConfig,
  PairingSessionInfo,
  ProviderHookStatus,
  SafeMacroKind,
} from "../../types/dock";

interface ConnectTabProps {
  hookStatuses: ProviderHookStatus[];
  companionStatus: CompanionHostStatus;
  companionDevices: CompanionDeviceInfo[];
  auditLogs: AuditLogEntry[];
  macros: MacroTileConfig[];
  pairingQr: PairingSessionInfo | null;
  agentSnapshot: AgentCenterSnapshot;
  settings: DockSettings;
  activeWorkspacePath: string;
  onInstallHook: (provider: string) => Promise<void> | void;
  onUninstallHook: (provider: string) => Promise<void> | void;
  onUpdateSettings: (next: DockSettings) => void;
  onGeneratePairingQr: () => void;
  onUpdateDeviceRole: (id: string, role: DeviceRole) => void;
  onRevokeDevice: (id: string) => void;
  onRunSafeMacro: (
    macroId: string,
    workspacePath?: string,
    confirmed?: boolean
  ) => Promise<MacroExecResult | null> | Promise<void> | void;
  onSaveMacrosList: (next: MacroTileConfig[]) => void;
  onCopyText: (txt: string, label: string) => void;
}

export const ConnectTab: React.FC<ConnectTabProps> = React.memo(({
  hookStatuses,
  companionStatus,
  companionDevices,
  auditLogs,
  macros,
  pairingQr,
  agentSnapshot,
  settings,
  activeWorkspacePath,
  onInstallHook,
  onUninstallHook,
  onUpdateSettings,
  onGeneratePairingQr,
  onUpdateDeviceRole,
  onRevokeDevice,
  onRunSafeMacro,
  onSaveMacrosList,
  onCopyText,
}) => {
  const [busyHook, setBusyHook] = useState<string | null>(null);
  const [showAdvancedSetup, setShowAdvancedSetup] = useState(false);
  const [editMacrosOpen, setEditMacrosOpen] = useState(false);
  const [newMacroLabel, setNewMacroLabel] = useState("");
  const [newMacroKind, setNewMacroKind] = useState<SafeMacroKind>("run_tests");
  const [qaPreviewUrl, setQaPreviewUrl] = useState<Record<string, string>>({});

  const installedHookCount = useMemo(
    () => hookStatuses.filter((h) => h.installed).length,
    [hookStatuses]
  );

  const activeDeviceCount = useMemo(
    () => companionDevices.filter((d) => !d.revoked).length,
    [companionDevices]
  );

  return (
    <div className="agent-edge-section">
      <div className="agent-dev-card">
        <div className="agent-session-top">
          <span className="agent-provider-name">
            <Plug size={13} /> One-Click AI Hooks
          </span>
          <span className="agent-confidence-tag">
            {installedHookCount}/{hookStatuses.length} ready
          </span>
        </div>
        <span className="settings-hint">
          Connect your AI coding CLIs for live approvals. Safe{" "}
          <code>.veliq.bak</code> backups created automatically.
        </span>
        {hookStatuses.map((h) => (
          <div key={h.provider} className="agent-hook-card">
            <div className="agent-session-top">
              <span className="agent-provider-name">{h.displayName}</span>
              <button
                type="button"
                disabled={busyHook === h.provider}
                className={`settings-btn ${
                  h.installed ? "is-danger-subtle" : "is-selected"
                }`}
                onClick={async () => {
                  setBusyHook(h.provider);
                  try {
                    if (h.installed) {
                      await onUninstallHook(h.provider);
                    } else {
                      await onInstallHook(h.provider);
                    }
                  } finally {
                    setBusyHook(null);
                  }
                }}
              >
                {busyHook === h.provider
                  ? "..."
                  : h.installed
                  ? "Disconnect"
                  : "Connect"}
              </button>
            </div>
            <span className="settings-hint">{h.notes}</span>
          </div>
        ))}
      </div>

      <div className="agent-dev-card">
        <div className="agent-session-top">
          <span className="agent-provider-name">
            <Plug size={13} /> PicoCode &amp; PicoStudio
          </span>
          <span className="agent-confidence-tag">Auto</span>
        </div>
        <span className="settings-hint">
          Local agents connect automatically through the VELIQ pipe — approvals
          appear on the Dock and can be allowed/denied here or from your phone.
          No hook install needed.
        </span>
      </div>

      <div className="agent-dev-card">
        <div className="agent-session-top">
          <span className="agent-provider-name">
            <Smartphone size={13} className="widget-accent-cyan" /> Mobile Companion (
            {companionStatus.running ? "Live" : "Off"})
          </span>
          <label className="agent-confidence-tag">
            <input
              type="checkbox"
              checked={settings.companionEnabled}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  companionEnabled: e.target.checked,
                })
              }
            />{" "}
            Enabled
          </label>
        </div>
        {companionStatus.running && companionStatus.bindUrl && (
          <>
            <div className="agent-action-btns">
              <button
                type="button"
                className="settings-btn"
                onClick={onGeneratePairingQr}
              >
                <QrCode size={12} /> Show Pair QR
              </button>
              <button
                type="button"
                className="settings-btn"
                onClick={() =>
                  onCopyText(
                    `${companionStatus.bindUrl}/companion.html`,
                    "Copied Companion URL"
                  )
                }
              >
                <Copy size={11} /> Copy URL
              </button>
            </div>
            {companionStatus.firewall && !companionStatus.firewall.rulePresent && (
              <button
                type="button"
                className="settings-btn"
                onClick={() =>
                  onCopyText(
                    companionStatus.firewall!.setupHint,
                    "Copied Admin PowerShell firewall rule"
                  )
                }
              >
                <Copy size={11} /> Copy Windows Firewall Cmd
              </button>
            )}
          </>
        )}
      </div>

      {pairingQr && (
        <div className="companion-qr-box">
          <img
            className="companion-qr-img"
            src={`data:image/svg+xml;utf8,${encodeURIComponent(pairingQr.qrSvg)}`}
            alt="veliq Companion Pairing QR"
          />
          <span className="companion-qr-caption">
            Scan with phone, then approve above
          </span>
          <code className="companion-qr-code">Code: {pairingQr.pairCode}</code>
        </div>
      )}

      <button
        type="button"
        className="vibe-disclosure-btn"
        onClick={() => setShowAdvancedSetup((v) => !v)}
      >
        <span>Paired Devices, Macro Pad &amp; Audit</span>
        <span>{showAdvancedSetup ? "Hide" : "Show"}</span>
      </button>

      {showAdvancedSetup && (
        <>
          <div className="agent-dev-card">
            <span className="agent-provider-name">
              Paired Devices ({activeDeviceCount})
            </span>
            {companionDevices.length === 0 ? (
              <span className="settings-hint">No paired devices yet.</span>
            ) : (
              companionDevices.map((d) => (
                <div key={d.id} className="agent-port-row">
                  <div className="agent-port-info">
                    <strong>
                      {d.name} {d.revoked ? "(Revoked)" : ""}
                    </strong>
                  </div>
                  {!d.revoked && (
                    <div className="agent-action-btns">
                      <select
                        className="settings-select"
                        value={d.role}
                        onChange={(e) =>
                          onUpdateDeviceRole(d.id, e.target.value as DeviceRole)
                        }
                      >
                        <option value="read_only">Read Only</option>
                        <option value="qa_writer">QA &amp; Tasks</option>
                        <option value="macro_runner">Macros &amp; QA</option>
                        <option value="approver">Full Approver</option>
                      </select>
                      <button
                        type="button"
                        className="settings-btn is-danger-subtle"
                        onClick={() => onRevokeDevice(d.id)}
                      >
                        Revoke
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="agent-dev-card">
            <div className="agent-session-top">
              <span className="agent-provider-name">Safe Macro Pad</span>
              <button
                type="button"
                className="settings-btn"
                onClick={() => setEditMacrosOpen((v) => !v)}
              >
                {editMacrosOpen ? "Done" : "Edit"}
              </button>
            </div>
            <div className="agent-project-chips">
              {macros.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className="agent-proj-chip"
                  onClick={() => {
                    if (
                      m.requiresConfirm &&
                      !window.confirm(`Run macro "${m.label}" (${m.kind})?`)
                    ) {
                      return;
                    }
                    void onRunSafeMacro(
                      m.id,
                      activeWorkspacePath || undefined,
                      m.requiresConfirm
                    );
                  }}
                >
                  {m.label}
                </button>
              ))}
            </div>
            {editMacrosOpen && (
              <div className="agent-hooks-drawer">
                <div className="notes-input-row">
                  <input
                    type="text"
                    className="notes-input"
                    placeholder="Macro label..."
                    value={newMacroLabel}
                    onChange={(e) => setNewMacroLabel(e.target.value)}
                  />
                  <select
                    className="settings-select"
                    value={newMacroKind}
                    onChange={(e) =>
                      setNewMacroKind(e.target.value as SafeMacroKind)
                    }
                  >
                    <option value="run_tests">Run Tests</option>
                    <option value="build_project">Build</option>
                    <option value="git_status">Git Status</option>
                    <option value="git_wip_checkpoint">WIP Stash</option>
                    <option value="focus_project">Focus IDE</option>
                  </select>
                  <button
                    type="button"
                    className="notes-add-btn"
                    onClick={() => {
                      const lbl = newMacroLabel.trim();
                      if (!lbl) return;
                      onSaveMacrosList([
                        ...macros,
                        {
                          id: `macro-${Date.now()}`,
                          label: lbl,
                          kind: newMacroKind,
                          workspacePath: activeWorkspacePath || null,
                          requiresConfirm:
                            newMacroKind === "git_wip_checkpoint" ||
                            newMacroKind === "build_project",
                          sortOrder: macros.length,
                        },
                      ]);
                      setNewMacroLabel("");
                    }}
                  >
                    <Plus size={13} />
                  </button>
                </div>
                {macros.map((m) => (
                  <div key={m.id} className="agent-port-row">
                    <span className="settings-hint">{m.label}</span>
                    <button
                      type="button"
                      className="note-del-btn"
                      onClick={() =>
                        onSaveMacrosList(macros.filter((x) => x.id !== m.id))
                      }
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {(agentSnapshot.qaIssues ?? []).length > 0 && (
            <div className="agent-dev-card">
              <span className="agent-provider-name">
                QA Reports ({agentSnapshot.qaIssues!.length})
              </span>
              {agentSnapshot.qaIssues!.slice(0, 3).map((q) => (
                <div key={q.id} className="agent-qa-item">
                  <div className="agent-port-row">
                    <span className="agent-port-info">
                      <strong>{q.title}</strong>
                    </span>
                    {q.attachmentId && (
                      <button
                        type="button"
                        className="settings-btn"
                        onClick={async () => {
                          if (qaPreviewUrl[q.id]) {
                            setQaPreviewUrl((prev) => {
                              const next = { ...prev };
                              delete next[q.id];
                              return next;
                            });
                            return;
                          }
                          const url = await dockBridge
                            .getQaAttachmentDataUrl(q.attachmentId!)
                            .catch(() => null);
                          if (url) {
                            setQaPreviewUrl((prev) => ({ ...prev, [q.id]: url }));
                          }
                        }}
                      >
                        {qaPreviewUrl[q.id] ? "Hide" : "View"}
                      </button>
                    )}
                  </div>
                  {qaPreviewUrl[q.id] && (
                    <img
                      src={qaPreviewUrl[q.id]}
                      alt={q.title}
                      className="agent-qa-img"
                    />
                  )}
                </div>
              ))}
            </div>
          )}

          {auditLogs.length > 0 && (
            <div className="agent-dev-card">
              <span className="agent-provider-name">Recent Activity Log</span>
              {auditLogs.slice(0, 4).map((a) => (
                <span key={a.id} className="settings-hint">
                  [{a.actor}] {a.action} → {a.outcome}
                </span>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
});
