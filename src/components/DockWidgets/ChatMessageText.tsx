import React, { useState } from "react";
import { Check, Copy } from "lucide-react";

interface CodeBlockProps {
  lang: string;
  code: string;
}

const CodeBlock: React.FC<CodeBlockProps> = ({ lang, code }) => {
  const [copied, setCopied] = useState(false);
  return (
    <div className="chat-code-block">
      <div className="chat-code-head">
        <span>{lang || "code"}</span>
        <button
          type="button"
          className="chat-code-copy"
          onClick={() => {
            void navigator.clipboard?.writeText(code);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1400);
          }}
        >
          {copied ? <Check size={10} /> : <Copy size={10} />}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
      <pre className="chat-code-pre">
        <code>{code}</code>
      </pre>
    </div>
  );
};

function renderInline(line: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRe = /(`[^`]+`|\*\*[^*]+\*\*)/g;
  let last = 0;
  let idx = 0;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(line)) !== null) {
    if (match.index > last) {
      nodes.push(line.slice(last, match.index));
    }
    const tok = match[0];
    if (tok.startsWith("`") && tok.endsWith("`")) {
      nodes.push(
        <code key={`${keyPrefix}-c-${idx++}`} className="chat-inline-code">
          {tok.slice(1, -1)}
        </code>
      );
    } else if (tok.startsWith("**") && tok.endsWith("**")) {
      nodes.push(<strong key={`${keyPrefix}-b-${idx++}`}>{tok.slice(2, -2)}</strong>);
    }
    last = match.index + tok.length;
  }
  if (last < line.length) {
    nodes.push(line.slice(last));
  }
  return nodes;
}

export const ChatMessageText: React.FC<{ content: string }> = React.memo(({ content }) => {
  // Split fenced code blocks safely
  const segments: Array<{ type: "text" | "code"; lang?: string; body: string }> = [];
  const fenceRe = /```([a-zA-Z0-9_+-]*)\r?\n([\s\S]*?)```/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = fenceRe.exec(content)) !== null) {
    if (m.index > last) {
      segments.push({ type: "text", body: content.slice(last, m.index) });
    }
    segments.push({ type: "code", lang: m[1] || "", body: m[2].replace(/\n$/, "") });
    last = m.index + m[0].length;
  }
  if (last < content.length) {
    segments.push({ type: "text", body: content.slice(last) });
  }

  return (
    <div className="chat-md-body">
      {segments.map((seg, sIdx) => {
        if (seg.type === "code") {
          return <CodeBlock key={`cb-${sIdx}`} lang={seg.lang ?? ""} code={seg.body} />;
        }
        const lines = seg.body.split(/\r?\n/);
        return (
          <div key={`tx-${sIdx}`} className="chat-md-text">
            {lines.map((ln, lIdx) => {
              const trimmed = ln.trim();
              if (!trimmed) {
                return <div key={`sp-${lIdx}`} className="chat-md-gap" />;
              }
              if (/^#{1,3}\s+/.test(trimmed)) {
                return (
                  <div key={`h-${lIdx}`} className="chat-md-heading">
                    {renderInline(trimmed.replace(/^#{1,3}\s+/, ""), `${sIdx}-${lIdx}`)}
                  </div>
                );
              }
              if (/^[-*•]\s+/.test(trimmed)) {
                return (
                  <div key={`li-${lIdx}`} className="chat-md-bullet">
                    <span className="chat-md-dot">•</span>
                    <span>{renderInline(trimmed.replace(/^[-*•]\s+/, ""), `${sIdx}-${lIdx}`)}</span>
                  </div>
                );
              }
              return (
                <p key={`p-${lIdx}`} className="chat-md-p">
                  {renderInline(ln, `${sIdx}-${lIdx}`)}
                </p>
              );
            })}
          </div>
        );
      })}
    </div>
  );
});
