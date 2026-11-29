import React from "react";
import {
  FileDown,
  FileText,
  FileUp,
  MessageSquare,
  RefreshCw,
  Search,
  Sparkles,
  Table2,
  Trash2,
  Zap,
} from "lucide-react";
import type { DocsLibraryItem, DocsSearchHit } from "../../bridge/dockBridge";

interface PicoDocsTabProps {
  docQuery: string;
  onDocQueryChange: (q: string) => void;
  onSearch: () => void;
  onPickFile: () => void;
  docsList: DocsLibraryItem[];
  docsLoading: boolean;
  onRefreshDocs: () => void;
  attachedDocId: number | null;
  onAttachToChat: (doc: DocsLibraryItem) => void;
  onAnalyze: (doc: DocsLibraryItem, kind: "brief" | "entities") => void;
  onExportWord: (doc: DocsLibraryItem) => void;
  onDeleteDoc: (doc: DocsLibraryItem) => void;
  docHits: DocsSearchHit[];
  busyLabel: string;
  onAskAboutHit: (hit: DocsSearchHit) => void;
}

export const PicoDocsTab: React.FC<PicoDocsTabProps> = React.memo(
  ({
    docQuery,
    onDocQueryChange,
    onSearch,
    onPickFile,
    docsList,
    docsLoading,
    onRefreshDocs,
    attachedDocId,
    onAttachToChat,
    onAnalyze,
    onExportWord,
    onDeleteDoc,
    docHits,
    busyLabel,
    onAskAboutHit,
  }) => {
    const busy = Boolean(busyLabel);

    return (
      <div className="pico-pane pico-docs-pane">
        {/* Offline Search Input */}
        <div className="notes-input-row">
          <input
            type="text"
            className="notes-input"
            placeholder="Search indexed PDFs & DOCX offline..."
            value={docQuery}
            onChange={(e) => onDocQueryChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") onSearch();
            }}
          />
          <button
            type="button"
            className="notes-add-btn"
            disabled={busy}
            onClick={onSearch}
            title="Offline Hybrid Search"
          >
            <Search size={12} />
          </button>
        </div>

        {/* Upload Dropzone */}
        <button
          type="button"
          className="pico-drop-banner"
          disabled={busy}
          onClick={onPickFile}
        >
          <FileUp size={13} />
          <span>
            {busyLabel || "Drop PDF / DOCX / MD / TXT or click to index locally"}
          </span>
        </button>

        {/* Document Vault List */}
        <div className="pico-vault-section">
          <div className="pico-section-head">
            <FileText size={11} />
            <span>Document Vault ({docsList.length})</span>
            <button
              type="button"
              className="pico-section-refresh"
              disabled={docsLoading}
              onClick={onRefreshDocs}
              title="Refresh indexed documents"
            >
              <RefreshCw size={10} className={docsLoading ? "spin-slow" : ""} />
            </button>
          </div>

          {docsList.length === 0 ? (
            <div className="pico-empty-hint">
              {docsLoading
                ? "Loading PicoDocs vault..."
                : "No indexed documents yet. Drop a PDF or DOCX above to build your offline RAG vault."}
            </div>
          ) : (
            <div className="pico-vault-list">
              {docsList.map((doc) => {
                const isAttached = attachedDocId === doc.id;
                return (
                  <div
                    key={doc.id}
                    className={`pico-vault-row ${isAttached ? "is-attached" : ""}`}
                  >
                    <div className="pico-vault-top">
                      <span className="pico-vault-name" title={doc.name}>
                        {doc.name}
                      </span>
                      <span className="pico-vault-meta">
                        {doc.pages}p · {doc.words.toLocaleString()}w
                      </span>
                    </div>
                    <div className="pico-vault-actions">
                      <button
                        type="button"
                        className={`pico-vault-btn ${isAttached ? "is-active" : ""}`}
                        onClick={() => onAttachToChat(doc)}
                        title={
                          isAttached
                            ? "Attached to Chat — click to open Chat"
                            : "Attach to Chat for grounded RAG Q&A"
                        }
                      >
                        <MessageSquare size={10} />
                        <span>{isAttached ? "In Chat" : "Chat"}</span>
                      </button>
                      <button
                        type="button"
                        className="pico-vault-btn"
                        disabled={busy}
                        onClick={() => onAnalyze(doc, "brief")}
                        title="Generate fast executive brief in Chat"
                      >
                        <Zap size={10} />
                        <span>Brief</span>
                      </button>
                      <button
                        type="button"
                        className="pico-vault-btn"
                        disabled={busy}
                        onClick={() => onAnalyze(doc, "entities")}
                        title="Extract people, dates, amounts & entities"
                      >
                        <Table2 size={10} />
                        <span>Entities</span>
                      </button>
                      <button
                        type="button"
                        className="pico-vault-btn"
                        disabled={busy}
                        onClick={() => onExportWord(doc)}
                        title="Convert & export as Word (.docx)"
                      >
                        <FileDown size={10} />
                        <span>.docx</span>
                      </button>
                      <button
                        type="button"
                        className="pico-vault-btn is-danger"
                        disabled={busy}
                        onClick={() => onDeleteDoc(doc)}
                        title={`Delete ${doc.name} from PicoDocs index`}
                      >
                        <Trash2 size={10} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Search Citation Hits */}
        {docHits.length > 0 && (
          <div className="pico-vault-section">
            <div className="pico-section-head">
              <Search size={11} />
              <span>Matching Passages ({docHits.length})</span>
            </div>
            <div className="assist-doc-hits">
              {docHits.map((hit, idx) => (
                <div key={`${hit.docName}-${hit.page}-${idx}`} className="assist-doc-hit">
                  <div className="assist-doc-hit-head">
                    <span className="assist-doc-name">
                      <FileText size={10} /> {hit.docName}
                    </span>
                    <div className="pico-hit-right">
                      <span className="assist-doc-page">p.{hit.page}</span>
                      <button
                        type="button"
                        className="pico-hit-ask"
                        onClick={() => onAskAboutHit(hit)}
                        title="Ask Pico AI about this passage"
                      >
                        <Sparkles size={9.5} /> Ask
                      </button>
                    </div>
                  </div>
                  <div className="assist-doc-snippet">{hit.snippet}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }
);
