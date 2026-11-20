import React from "react";

interface DockTooltipProps {
  text: string;
  port?: number | null;
  agentLabel?: string | null;
  agentStatus?: string | null;
}

export const DockTooltip: React.FC<DockTooltipProps> = ({
  text,
  port,
  agentLabel,
  agentStatus,
}) => {
  return (
    <span className="dock-tooltip">
      <span className="dock-tooltip-main">{text}</span>
      {(port || agentLabel) && (
        <span className="dock-tooltip-meta">
          {port ? <span className="dock-tooltip-port">:{port}</span> : null}
          {agentLabel ? (
            <span className={`dock-tooltip-agent status-${agentStatus ?? "idle"}`}>
              {agentLabel}
            </span>
          ) : null}
        </span>
      )}
    </span>
  );
};
