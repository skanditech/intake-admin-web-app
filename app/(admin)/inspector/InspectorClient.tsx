"use client";
import { useEffect, useRef, useState } from "react";
import RecipeEditor from "./RecipeEditor";
import Modal from "./Modal";
import { type RecipeOverview } from "@/lib/recipe-schema";

export default function InspectorClient() {
  const [targetUrl, setTargetUrl] = useState("");
  const [iframeUrl, setIframeUrl] = useState<string | null>(null);
  const [inspectMode, setInspectMode] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);
  const [activeModal, setActiveModal] = useState<"captures" | "recipe" | null>(
    null
  );
  const [captures, setCaptures] = useState<
    Array<{
      label: string;
      note?: string;
      selector: { css?: string; xpath?: string };
      context: "card" | "field" | "pagination" | "other";
      html?: string;
      elementInfo?: {
        tagName: string;
        id: string | null;
        className: string | null;
        childrenCount: number;
        textContent: string | null;
      };
    }>
  >([]);

  const iframeRef = useRef<HTMLIFrameElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  function load() {
    if (!targetUrl) return;
    setIframeUrl(`/api/proxy?url=${encodeURIComponent(targetUrl)}`);
  }

  function closeIframe() {
    setIframeUrl(null);
    setInspectMode(false);
    setTargetUrl("");
  }

  function exportToMarkdown() {
    if (captures.length === 0) {
      alert("No selectors to export");
      return;
    }

    const markdown = generateMarkdown(targetUrl, captures);

    // Create blob and download
    const blob = new Blob([markdown], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const timestamp = new Date().toISOString().split("T")[0];
    const domain = new URL(targetUrl).hostname.replace(/\./g, "-");
    a.download = `selectors-${domain}-${timestamp}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    console.log("Exported markdown with", captures.length, "captures");
  }

  function generateMarkdown(url: string, captures: any[]): string {
    const lines: string[] = [];

    // Header
    lines.push(`# Captured Selectors`);
    lines.push(``);
    lines.push(`**URL:** ${url}`);
    lines.push(`**Date:** ${new Date().toLocaleString()}`);
    lines.push(`**Total Captures:** ${captures.length}`);
    lines.push(``);
    lines.push(`---`);
    lines.push(``);

    // Each capture
    captures.forEach((capture, index) => {
      lines.push(`## ${index + 1}. ${capture.label}`);
      lines.push(``);

      // Metadata table
      lines.push(`| Property | Value |`);
      lines.push(`|----------|-------|`);
      lines.push(`| Context | \`${capture.context}\` |`);

      if (capture.elementInfo) {
        lines.push(`| Tag | \`${capture.elementInfo.tagName}\` |`);
        if (capture.elementInfo.id) {
          lines.push(`| ID | \`#${capture.elementInfo.id}\` |`);
        }
        if (capture.elementInfo.className) {
          lines.push(`| Classes | \`${capture.elementInfo.className}\` |`);
        }
        lines.push(`| Children | ${capture.elementInfo.childrenCount} |`);
      }

      lines.push(``);

      // Note/Description
      if (capture.note) {
        lines.push(`**Note:** ${capture.note}`);
        lines.push(``);
      }

      // CSS Selector
      lines.push(`### CSS Selector`);
      lines.push(``);
      lines.push(`\`\`\`css`);
      lines.push(capture.selector?.css || capture.selector?.xpath || "");
      lines.push(`\`\`\``);
      lines.push(``);

      // Text Content Preview
      if (capture.elementInfo?.textContent) {
        lines.push(`### Text Content Preview`);
        lines.push(``);
        lines.push(`> ${capture.elementInfo.textContent}`);
        lines.push(``);
      }

      // HTML Code
      if (capture.html) {
        lines.push(`### HTML Code`);
        lines.push(``);
        lines.push(`<details>`);
        lines.push(
          `<summary>Click to expand (${capture.html.length} characters)</summary>`
        );
        lines.push(``);
        lines.push(`\`\`\`html`);
        lines.push(capture.html);
        lines.push(`\`\`\``);
        lines.push(``);
        lines.push(`</details>`);
        lines.push(``);
      }

      lines.push(`---`);
      lines.push(``);
    });

    // Footer with summary
    lines.push(`## Summary`);
    lines.push(``);

    const contextCounts = captures.reduce((acc, c) => {
      acc[c.context] = (acc[c.context] || 0) + 1;
      return acc;
    }, {} as Record<string, number>);

    lines.push(`**Captures by Context:**`);
    Object.entries(contextCounts).forEach(([context, count]) => {
      lines.push(`- ${context}: ${count}`);
    });

    return lines.join("\n");
  }

  // Handle messages from the iframe overlay
  useEffect(() => {
    function onMessage(ev: MessageEvent) {
      if (!ev.data || typeof ev.data !== "object") return;

      if (ev.data.type === "INSPECTOR_READY") {
        console.log("Overlay ready!");
        setOverlayReady(true);
      }

      if (ev.data.type === "INSPECTOR_CAPTURE") {
        const payload = ev.data.payload;
        console.log("Captured element:", {
          ...payload,
          html: payload.html ? `${payload.html.length} characters` : "none",
        });
        setCaptures((prev) => [...prev, payload]);
      }
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  // Track overlay ready state
  const [overlayReady, setOverlayReady] = useState(false);

  // Inject overlay script when iframe loads
  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;

    function onLoad() {
      setOverlayReady(false);
      try {
        const doc = iframe.contentDocument;
        if (!doc) {
          console.error("Cannot access iframe contentDocument");
          return;
        }

        // Check if script already exists
        const existingScript = doc.querySelector(
          'script[src="/inspector/overlay.js"]'
        );
        if (existingScript) {
          console.log("Overlay script already exists");
          return;
        }

        const s = doc.createElement("script");
        s.src = "/inspector/overlay.js";
        s.onload = () => console.log("Overlay script loaded successfully");
        s.onerror = () => console.error("Overlay script failed to load");
        doc.documentElement.appendChild(s);
        console.log("Overlay script injected");
      } catch (e) {
        console.error("Overlay inject failed:", e);
      }
    }

    iframe.addEventListener("load", onLoad);
    return () => iframe.removeEventListener("load", onLoad);
  }, [iframeUrl]);

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node)
      ) {
        setShowDropdown(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Toggle inspect mode (tell iframe to enable/disable overlay)
  function toggleInspect() {
    if (!overlayReady) {
      console.warn("Overlay not ready yet");
      alert("Overlay is not ready yet. Please wait a moment and try again.");
      return;
    }

    setInspectMode((v) => {
      const next = !v;
      console.log(`${next ? "Enabling" : "Disabling"} inspect mode`);
      iframeRef.current?.contentWindow?.postMessage(
        { type: "INSPECTOR_TOGGLE", enabled: next },
        "*"
      );
      return next;
    });
    setShowDropdown(false);
  }

  // If no iframe is loaded, show only the address bar
  if (!iframeUrl) {
    return (
      <div className="flex items-center justify-center min-h-[80vh]">
        <div className="w-full max-w-2xl space-y-4">
          <h2 className="text-xl font-semibold text-center text-slate-700">
            Enter Broker Website URL
          </h2>
          <div className="flex gap-2">
            <input
              className="border rounded px-4 py-3 w-full text-lg"
              placeholder="https://example-broker.se/"
              value={targetUrl}
              onChange={(e) => setTargetUrl(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && load()}
            />
            <button
              className="px-6 py-3 rounded bg-black text-white font-medium hover:bg-slate-800 transition-colors"
              onClick={load}
            >
              Load
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Full-screen preview with floating toolbar
  return (
    <>
      <div className="fixed inset-0 flex flex-col">
        {/* Floating Toolbar */}
        <div className="absolute top-4 right-4 z-40 flex items-center gap-2">
          {/* URL Display */}
          <div className="bg-white/95 backdrop-blur-sm rounded-lg shadow-lg px-4 py-2 max-w-md">
            <div className="text-xs text-slate-500 truncate">{targetUrl}</div>
          </div>

          {/* Inspect Mode Toggle */}
          <button
            className={`px-4 py-2 rounded-lg font-medium shadow-lg transition-colors ${
              inspectMode
                ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                : overlayReady
                ? "bg-white/95 hover:bg-slate-100 text-slate-700"
                : "bg-slate-300 text-slate-500 cursor-not-allowed"
            }`}
            onClick={toggleInspect}
            disabled={!overlayReady}
          >
            {inspectMode
              ? "Stop Inspect"
              : overlayReady
              ? "Start Inspect"
              : "Loading..."}
          </button>

          {/* Dropdown Menu */}
          <div className="relative" ref={dropdownRef}>
            <button
              className="px-4 py-2 rounded-lg bg-white/95 hover:bg-slate-100 shadow-lg font-medium text-slate-700 flex items-center gap-2 transition-colors"
              onClick={() => setShowDropdown(!showDropdown)}
            >
              Tools
              <svg
                className={`w-4 h-4 transition-transform ${
                  showDropdown ? "rotate-180" : ""
                }`}
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path d="M19 9l-7 7-7-7"></path>
              </svg>
            </button>

            {showDropdown && (
              <div className="absolute right-0 mt-2 w-56 bg-white rounded-lg shadow-xl border overflow-hidden">
                <button
                  className="w-full px-4 py-3 text-left hover:bg-slate-50 flex items-center justify-between transition-colors"
                  onClick={() => {
                    setActiveModal("captures");
                    setShowDropdown(false);
                  }}
                >
                  <span>Captured Selectors</span>
                  <span className="text-xs bg-slate-200 px-2 py-0.5 rounded-full">
                    {captures.length}
                  </span>
                </button>
                <button
                  className="w-full px-4 py-3 text-left hover:bg-slate-50 transition-colors border-t"
                  onClick={() => {
                    setActiveModal("recipe");
                    setShowDropdown(false);
                  }}
                >
                  Recipe JSON Editor
                </button>
                <button
                  className="w-full px-4 py-3 text-left hover:bg-slate-50 transition-colors border-t disabled:opacity-50 disabled:cursor-not-allowed"
                  onClick={() => {
                    exportToMarkdown();
                    setShowDropdown(false);
                  }}
                  disabled={captures.length === 0}
                >
                  Export to Markdown
                </button>
                <button
                  className="w-full px-4 py-3 text-left hover:bg-red-50 text-red-600 transition-colors border-t"
                  onClick={() => {
                    closeIframe();
                    setShowDropdown(false);
                  }}
                >
                  Close Preview
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Full-screen Iframe */}
        <iframe
          ref={iframeRef}
          src={iframeUrl}
          className="w-full h-full border-0"
          // Note: allow-scripts + allow-same-origin can escape sandbox, but required for:
          // 1. Overlay script injection (contentDocument access)
          // 2. postMessage communication between iframe and parent
          // allow-modals is needed for prompt() in overlay script
          // This is acceptable for internal admin tool with controlled proxy
          sandbox="allow-scripts allow-same-origin allow-popups allow-forms allow-modals"
        />
      </div>

      {/* Modals */}
      <Modal
        isOpen={activeModal === "captures"}
        onClose={() => setActiveModal(null)}
        title="Captured Selectors"
        size="lg"
      >
        <div className="space-y-4">
          {captures.length > 0 && (
            <div className="flex items-center justify-between pb-3 border-b">
              <div className="text-sm text-slate-600">
                {captures.length} selector{captures.length !== 1 ? "s" : ""}{" "}
                captured
              </div>
              <button
                onClick={exportToMarkdown}
                className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded text-sm font-medium transition-colors flex items-center gap-2"
              >
                <svg
                  className="w-4 h-4"
                  fill="none"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"></path>
                </svg>
                Export to Markdown
              </button>
            </div>
          )}
          <CapturedList captures={captures} />
        </div>
      </Modal>

      <Modal
        isOpen={activeModal === "recipe"}
        onClose={() => setActiveModal(null)}
        title="Recipe JSON Editor"
        size="full"
      >
        <RecipeEditor
          initial={createDraftRecipe(targetUrl, captures)}
          onGenerate={(updated) => {
            console.log("Recipe updated:", updated);
          }}
        />
      </Modal>
    </>
  );
}

function CapturedList({ captures }: { captures: any[] }) {
  const [expandedIndex, setExpandedIndex] = useState<number | null>(null);

  if (captures.length === 0) {
    return (
      <div className="text-center py-12 text-slate-500">
        <svg
          className="w-16 h-16 mx-auto mb-4 text-slate-300"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="2"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"></path>
        </svg>
        <p className="text-lg font-medium">No selectors captured yet</p>
        <p className="text-sm mt-2">
          Click &quot;Start Inspect&quot; and select elements on the page
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {captures.map((c, i) => (
        <div
          key={i}
          className="bg-slate-50 border border-slate-200 rounded-lg p-4 hover:border-slate-300 transition-colors"
        >
          <div className="flex items-start justify-between gap-3 mb-2">
            <h3 className="font-semibold text-slate-900">{c.label}</h3>
            <span className="text-xs bg-slate-200 text-slate-700 px-2 py-1 rounded">
              {c.context}
            </span>
          </div>
          {c.note && (
            <p className="text-sm text-slate-600 mb-2 italic">{c.note}</p>
          )}

          {/* Element Info */}
          {c.elementInfo && (
            <div className="text-xs text-slate-600 mb-2 space-y-1">
              <div>
                <span className="font-medium">Tag:</span>{" "}
                {c.elementInfo.tagName}
                {c.elementInfo.id && (
                  <span className="ml-2">
                    <span className="font-medium">ID:</span> #{c.elementInfo.id}
                  </span>
                )}
              </div>
              <div>
                <span className="font-medium">Children:</span>{" "}
                {c.elementInfo.childrenCount}
              </div>
              {c.elementInfo.textContent && (
                <div>
                  <span className="font-medium">Text:</span>{" "}
                  {c.elementInfo.textContent}
                </div>
              )}
            </div>
          )}

          {/* CSS Selector */}
          <div className="bg-white rounded border border-slate-200 p-2 mb-2">
            <div className="text-xs font-medium text-slate-500 mb-1">
              CSS Selector:
            </div>
            <code className="text-xs text-slate-800 break-all font-mono">
              {c.selector?.css || c.selector?.xpath}
            </code>
          </div>

          {/* HTML Code (collapsible) */}
          {c.html && (
            <div>
              <button
                className="text-xs text-blue-600 hover:text-blue-800 font-medium mb-2 flex items-center gap-1"
                onClick={() => setExpandedIndex(expandedIndex === i ? null : i)}
              >
                <svg
                  className={`w-3 h-3 transition-transform ${
                    expandedIndex === i ? "rotate-90" : ""
                  }`}
                  fill="none"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path d="M9 5l7 7-7 7"></path>
                </svg>
                {expandedIndex === i ? "Hide" : "Show"} HTML Code (
                {c.html.length} chars)
              </button>
              {expandedIndex === i && (
                <div className="bg-slate-900 rounded border border-slate-700 p-3 max-h-64 overflow-auto">
                  <pre className="text-xs text-slate-100 font-mono whitespace-pre-wrap break-all">
                    {c.html}
                  </pre>
                  <button
                    className="mt-2 px-2 py-1 bg-slate-700 hover:bg-slate-600 text-white text-xs rounded"
                    onClick={() => {
                      navigator.clipboard.writeText(c.html);
                      alert("HTML copied to clipboard!");
                    }}
                  >
                    Copy HTML
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function createDraftRecipe(url: string, captures: any[]): RecipeOverview {
  const listUrl = url || "";
  const card = captures.find((c) => c.context === "card");
  const title = captures.find((c) => c.label.toLowerCase().includes("title"));
  const price = captures.find((c) => c.label.toLowerCase().includes("price"));
  const image = captures.find((c) => c.label.toLowerCase().includes("image"));
  const link = captures.find((c) => c.label.toLowerCase().includes("detail"));

  return {
    phase: "overview",
    entry: { url: listUrl },
    pagination: { type: "auto", maxPages: 10 },
    card: {
      selector: card?.selector?.css || ".listing-card",
      fields: {
        title: { css: title?.selector?.css || ".title", attr: "text" },
        price: { css: price?.selector?.css || ".price", attr: "text" },
        image: {
          css: image?.selector?.css || "img",
          attr: "src",
          absolute: true,
        },
        detailUrl: {
          css: link?.selector?.css || "a",
          attr: "href",
          absolute: true,
        },
      },
    },
    transforms: {},
    rateLimit: { delayMs: 1200, maxPerMinute: 40 },
  };
}
