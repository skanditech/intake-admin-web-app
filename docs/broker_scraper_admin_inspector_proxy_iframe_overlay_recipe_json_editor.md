# Broker Scraper – Admin Inspector (Proxy + Iframe, Overlay, Recipe JSON Editor)

> **Scope (Phase 1)**: Implement an internal admin tool in **Next.js 15 (App Router)** that lets us: (1) open a broker site in an iframe via a server-side **proxy**; (2) overlay an **Inspector** to capture selectors with labels and notes; (3) review/edit a **Recipe JSON** in an editor component.
>
> **Not in this doc**: Playwright runner, DynamoDB persistence, LLM draft button (covered in separate specs). This doc focuses on the three core UI/building blocks requested.

---

## 0) Tech assumptions & dependencies

- **Next.js 15** with **App Router** (`app/` directory) and **TypeScript**.
- **TailwindCSS** (optional but used in examples).
- **Zod** for Recipe schema validation.
- **Iframe proxying** implemented via a server route (`app/api/proxy/route.ts`).
- **postMessage** for iframe ↔ parent communication.
- **No external storage** yet; keep in memory or local state for now.

```bash
pnpm add zod
pnpm add -D @types/node
```

---

## 1) File structure (suggested)

```
app/
  (admin)/
    inspector/
      page.tsx                  # Admin page with URL input, iframe viewer, overlay controls, recipe editor
      InspectorClient.tsx       # Client-side component hosting iframe + overlay UI + event handling
      RecipeEditor.tsx          # JSON editor with Zod validation
      useInspectorStore.ts      # Zustand or simple React state hooks (optional)
  api/
    proxy/route.ts              # Server-side fetch proxy
lib/
  recipe-schema.ts              # Zod schema + default template
  postmessage.ts                # Message types for iframe ↔ parent
components/
public/
  inspector/overlay.js          # Injected overlay script (served static) – or inline injection
```

> You can inline `overlay.js` into the iframe via a `<script>` injection (response rewrite) or load as an external script from `/inspector/overlay.js` (simpler for caching & updates).

---

## 2) Proxy API (server-side fetch → stream to iframe)

**Goal**: Bypass CORS and load 3rd-party broker sites in an iframe under our origin. This is internal-only; gate with auth if needed.

**Security**:

- Strip security-sensitive headers; disallow cookies to pass through.
- Add a **Content-Security-Policy** and **sandbox** on the iframe to reduce risk.
- Optional allowlist for domains we intend to inspect.

**`app/api/proxy/route.ts`**

```ts
import { NextRequest, NextResponse } from "next/server";

// Optional: restrict to certain hosts
const ALLOWLIST = [/\.se$/, /localhost/];

function isAllowed(url: URL) {
  return ALLOWLIST.some((r) => r.test(url.hostname));
}

export async function GET(req: NextRequest) {
  const target = req.nextUrl.searchParams.get("url");
  if (!target)
    return NextResponse.json({ error: "Missing url" }, { status: 400 });

  let url: URL;
  try {
    url = new URL(target);
  } catch {
    return NextResponse.json({ error: "Invalid url" }, { status: 400 });
  }

  if (!isAllowed(url)) {
    return NextResponse.json({ error: "Host not allowed" }, { status: 403 });
  }

  // Basic fetch; no credentials
  const upstream = await fetch(url.toString(), {
    method: "GET",
    headers: {
      // Present a normal browser UA to avoid bot blocks
      "user-agent": req.headers.get("user-agent") || "Mozilla/5.0",
      accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    },
    redirect: "follow",
  });

  // Only allow HTML (for the inspector)
  const contentType = upstream.headers.get("content-type") || "";
  if (!contentType.includes("text/html")) {
    return NextResponse.json({ error: "Non-HTML content" }, { status: 415 });
  }

  // Stream the response unchanged for now. (Advanced: inject overlay <script> here.)
  // Remove CSP headers to avoid blocking our overlay script if we load it externally.
  const headers = new Headers(upstream.headers);
  headers.delete("content-security-policy");
  headers.set("x-proxied-by", "admin-inspector");

  const body = upstream.body; // ReadableStream
  return new NextResponse(body, {
    status: upstream.status,
    headers,
  });
}
```

**Iframe URL usage:** `src={`/api/proxy?url=${encodeURIComponent(targetUrl)}`}`

> **Future (optional)**: HTML rewrite to inject `<script src="/inspector/overlay.js">` at the end of `<body>`. For now, we will mount an overlay from the **parent** using `postMessage` + an injected script via `page.addScriptTag` in a later Playwright runner, or via a bookmarklet UX.

---

## 3) Admin page (URL input + iframe viewer + overlay toggles + recipe editor)

**`app/(admin)/inspector/page.tsx`**

```tsx
import InspectorClient from "./InspectorClient";

export default function Page() {
  return (
    <div className="p-6 space-y-4">
      <h1 className="text-2xl font-semibold">Inspector (Phase 1)</h1>
      <InspectorClient />
    </div>
  );
}
```

**`app/(admin)/inspector/InspectorClient.tsx`**

```tsx
"use client";
import { useEffect, useRef, useState } from "react";
import RecipeEditor from "./RecipeEditor";
import { z } from "zod";
import { RecipeOverviewSchema, type RecipeOverview } from "@/lib/recipe-schema";

export default function InspectorClient() {
  const [targetUrl, setTargetUrl] = useState("");
  const [iframeUrl, setIframeUrl] = useState<string | null>(null);
  const [inspectMode, setInspectMode] = useState(false);
  const [captures, setCaptures] = useState<
    Array<{
      label: string;
      note?: string;
      selector: { css?: string; xpath?: string };
      context: "card" | "field" | "pagination" | "other";
    }>
  >([]);

  const iframeRef = useRef<HTMLIFrameElement>(null);

  function load() {
    if (!targetUrl) return;
    setIframeUrl(`/api/proxy?url=${encodeURIComponent(targetUrl)}`);
  }

  // Handle messages from the iframe overlay
  useEffect(() => {
    function onMessage(ev: MessageEvent) {
      if (!ev.data || typeof ev.data !== "object") return;
      if (ev.data.type === "INSPECTOR_CAPTURE") {
        setCaptures((prev) => [...prev, ev.data.payload]);
      }
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  // Toggle inspect mode (tell iframe to enable/disable overlay)
  function toggleInspect() {
    setInspectMode((v) => {
      const next = !v;
      iframeRef.current?.contentWindow?.postMessage(
        { type: "INSPECTOR_TOGGLE", enabled: next },
        "*"
      );
      return next;
    });
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
      <div className="space-y-3">
        <div className="flex gap-2">
          <input
            className="border rounded px-3 py-2 w-full"
            placeholder="https://example-broker.se/"
            value={targetUrl}
            onChange={(e) => setTargetUrl(e.target.value)}
          />
          <button
            className="px-4 py-2 rounded bg-black text-white"
            onClick={load}
          >
            Load
          </button>
          <button
            className={`px-4 py-2 rounded ${
              inspectMode ? "bg-emerald-600" : "bg-slate-700"
            } text-white`}
            onClick={toggleInspect}
            disabled={!iframeUrl}
          >
            {inspectMode ? "Inspecting… (esc to exit)" : "Start Inspect"}
          </button>
        </div>

        <div className="border rounded overflow-hidden shadow">
          {iframeUrl ? (
            <iframe
              ref={iframeRef}
              src={iframeUrl}
              className="w-full h-[70vh]"
              sandbox="allow-scripts allow-same-origin allow-popups allow-forms"
            />
          ) : (
            <div className="p-10 text-slate-500">
              Enter a URL and click Load.
            </div>
          )}
        </div>

        <CapturedList captures={captures} />
      </div>

      <div className="space-y-3">
        <RecipeEditor
          initial={createDraftRecipe(targetUrl, captures)}
          onGenerate={(updated) => {
            // For now, just log; wire to API/LLM later
            console.log("Recipe updated:", updated);
          }}
        />
      </div>
    </div>
  );
}

function CapturedList({ captures }: { captures: any[] }) {
  return (
    <div className="border rounded p-3">
      <div className="font-medium mb-2">Captured selectors</div>
      {captures.length === 0 && (
        <div className="text-sm text-slate-500">Nothing captured yet.</div>
      )}
      <ul className="space-y-2 max-h-60 overflow-auto">
        {captures.map((c, i) => (
          <li key={i} className="text-sm bg-slate-50 border rounded p-2">
            <div className="flex justify-between gap-2">
              <span className="font-semibold">{c.label}</span>
              <span className="text-xs text-slate-500">{c.context}</span>
            </div>
            {c.note && <div className="text-xs text-slate-600">{c.note}</div>}
            <code className="block text-xs mt-1 break-all">
              {c.selector?.css || c.selector?.xpath}
            </code>
          </li>
        ))}
      </ul>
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
```

---

## 4) Overlay script (in-iframe element picker)

We mount a lightweight overlay inside the iframe’d page using `postMessage`. This approach **does not modify** the proxied HTML on the server; the overlay runs client-side when you toggle Inspect.

**`public/inspector/overlay.js`**

```js
(function () {
  if (window.__INSPECTOR_READY__) return; // prevent double mount
  window.__INSPECTOR_READY__ = true;

  let enabled = false;
  let highlightEl = null;
  const box = document.createElement("div");
  Object.assign(box.style, {
    position: "fixed",
    pointerEvents: "none",
    zIndex: 2147483646,
    border: "2px solid #10b981",
    background: "rgba(16,185,129,0.08)",
  });

  function updateBox(el) {
    const rect = el.getBoundingClientRect();
    box.style.left = rect.left + "px";
    box.style.top = rect.top + "px";
    box.style.width = rect.width + "px";
    box.style.height = rect.height + "px";
    if (!box.parentNode) document.body.appendChild(box);
  }

  function computeCssSelector(el) {
    if (!(el instanceof Element)) return "";
    const parts = [];
    while (el && el.nodeType === 1 && parts.length < 5) {
      let selector = el.nodeName.toLowerCase();
      if (el.id) {
        selector += `#${CSS.escape(el.id)}`;
        parts.push(selector);
        break;
      }
      const className = (el.className || "")
        .toString()
        .trim()
        .split(/\s+/)
        .filter(Boolean);
      if (className.length)
        selector += "." + className.map((c) => CSS.escape(c)).join(".");
      const parent = el.parentElement;
      if (parent) {
        const siblings = Array.from(parent.children).filter(
          (n) => n.nodeName === el.nodeName
        );
        if (siblings.length > 1)
          selector += `:nth-of-type(${siblings.indexOf(el) + 1})`;
      }
      parts.unshift(selector);
      el = el.parentElement;
    }
    return parts.join(" > ");
  }

  function onMove(e) {
    if (!enabled) return;
    const el = e.target;
    highlightEl = el;
    updateBox(el);
  }

  function onClick(e) {
    if (!enabled) return;
    e.preventDefault();
    e.stopPropagation();
    const el = e.target;
    const selector = computeCssSelector(el);
    const label = prompt(
      'Label for this element (e.g., "listing title", "card", "price")?'
    );
    if (!label) return;
    const note = prompt(
      'Optional note/instruction (e.g., "click to load more")'
    );

    let context = "field";
    if (label.toLowerCase().includes("card")) context = "card";
    else if (
      label.toLowerCase().includes("price") ||
      label.toLowerCase().includes("title")
    )
      context = "field";
    else if (
      label.toLowerCase().includes("next") ||
      label.toLowerCase().includes("page")
    )
      context = "pagination";

    window.parent.postMessage(
      {
        type: "INSPECTOR_CAPTURE",
        payload: { label, note, context, selector: { css: selector } },
      },
      "*"
    );
  }

  function enable() {
    if (enabled) return;
    enabled = true;
    document.addEventListener("mousemove", onMove, true);
    document.addEventListener("click", onClick, true);
    document.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Escape") disable();
      },
      true
    );
  }

  function disable() {
    enabled = false;
    box.remove();
    document.removeEventListener("mousemove", onMove, true);
    document.removeEventListener("click", onClick, true);
  }

  // Listen for toggle from parent
  window.addEventListener("message", (ev) => {
    if (!ev.data || typeof ev.data !== "object") return;
    if (ev.data.type === "INSPECTOR_TOGGLE") {
      ev.data.enabled ? enable() : disable();
    }
  });

  // Self-register so parent can verify presence (optional)
  window.parent.postMessage({ type: "INSPECTOR_READY" }, "*");
})();
```

**Mounting the overlay inside iframe**: because the proxied page is same-origin to your app (_served from_ `/api/proxy`), you can inject the overlay by adding a small script tag via a **content script loader**. Simplest: include this at the top of your iframe’d page using a URL param hack, or request the operator to paste this into devtools. Better: automatically load it by appending a `<script src="/inspector/overlay.js">` in a post-load step using `contentWindow.document` (works only if iframe is same-origin after proxying).

In `InspectorClient`, after iframe loads:

```tsx
useEffect(() => {
  const iframe = iframeRef.current;
  if (!iframe) return;
  function onLoad() {
    try {
      const doc = iframe.contentDocument;
      if (!doc) return;
      const s = doc.createElement("script");
      s.src = "/inspector/overlay.js";
      doc.documentElement.appendChild(s);
    } catch (e) {
      console.warn("Overlay inject failed", e);
    }
  }
  iframe.addEventListener("load", onLoad);
  return () => iframe.removeEventListener("load", onLoad);
}, [iframeUrl]);
```

> If CSP blocks external scripts, consider modifying the proxy to **inject inline** overlay (HTML rewrite) or strip CSP (already shown). Use carefully in internal tools only.

---

## 5) postMessage contract

**Parent → iframe:**

```ts
{ type: 'INSPECTOR_TOGGLE', enabled: boolean }
```

**Iframe → parent:**

```ts
{ type: 'INSPECTOR_READY' }
{ type: 'INSPECTOR_CAPTURE', payload: { label: string; note?: string; context: 'card'|'field'|'pagination'|'other'; selector: { css?: string; xpath?: string } } }
```

Validate message `origin` if you tighten security. For now, internal use only.

---

## 6) Recipe schema (Zod) + JSON editor

**`lib/recipe-schema.ts`**

```ts
import { z } from "zod";

export const FieldSelectorSchema = z.object({
  css: z.string().optional(),
  xpath: z.string().optional(),
  attr: z.enum(["text", "html", "src", "href"]).optional(),
  absolute: z.boolean().optional(),
});

export const RecipeOverviewSchema = z.object({
  phase: z.literal("overview"),
  entry: z.object({ url: z.string().url() }),
  pagination: z.object({
    type: z
      .enum(["auto", "param", "link", "button", "infinite"])
      .default("auto"),
    paramKey: z.string().optional(),
    nextSelector: z.string().optional(),
    maxPages: z.number().int().positive().max(200).default(10),
  }),
  card: z.object({
    selector: z.string(),
    fields: z.object({
      title: FieldSelectorSchema.optional(),
      price: FieldSelectorSchema.optional(),
      address: FieldSelectorSchema.optional(),
      image: FieldSelectorSchema.optional(),
      detailUrl: FieldSelectorSchema.optional(),
      description: FieldSelectorSchema.optional(),
    }),
  }),
  transforms: z.record(z.any()).optional(),
  rateLimit: z
    .object({
      delayMs: z.number().int().positive(),
      maxPerMinute: z.number().int().positive(),
    })
    .optional(),
});

export type RecipeOverview = z.infer<typeof RecipeOverviewSchema>;
```

**`app/(admin)/inspector/RecipeEditor.tsx`**

```tsx
"use client";
import { useEffect, useState } from "react";
import { z } from "zod";
import { RecipeOverviewSchema, type RecipeOverview } from "@/lib/recipe-schema";

export default function RecipeEditor({
  initial,
  onGenerate,
}: {
  initial: RecipeOverview;
  onGenerate: (r: RecipeOverview) => void;
}) {
  const [text, setText] = useState<string>(JSON.stringify(initial, null, 2));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setText(JSON.stringify(initial, null, 2));
  }, [initial]);

  function validateAndSave() {
    try {
      const parsed = JSON.parse(text);
      const recipe = RecipeOverviewSchema.parse(parsed);
      setError(null);
      onGenerate(recipe);
    } catch (e: any) {
      setError(e.message);
    }
  }

  return (
    <div className="border rounded p-3 space-y-2">
      <div className="flex items-center justify-between">
        <div className="font-medium">Recipe JSON (overview)</div>
        <div className="flex gap-2">
          <button
            className="px-3 py-1.5 rounded bg-slate-700 text-white"
            onClick={validateAndSave}
          >
            Save
          </button>
          {/* Future: LLM button here */}
          <button
            className="px-3 py-1.5 rounded bg-emerald-600 text-white"
            onClick={() => alert("LLM draft coming soon")}
          >
            Draft with LLM
          </button>
        </div>
      </div>
      <textarea
        className="w-full h-[420px] font-mono text-sm border rounded p-2"
        spellCheck={false}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {error && (
        <div className="text-sm text-red-600 whitespace-pre-wrap">{error}</div>
      )}
    </div>
  );
}
```

---

## 7) Wiring the overlay into the iframe

- After you click **Start Inspect**, we send `INSPECTOR_TOGGLE { enabled: true }` to the iframe.
- The iframe (overlay.js) listens, activates hover highlight, and on click prompts for **label** and **note**.
- It posts a capture back to the parent with `{ label, note, context, selector.css }`.
- We show these in the **Captured selectors** list and prefill the Recipe JSON (draft function).

> **Tip**: You can add small quick-buttons under the iframe: “Mark Card”, “Mark Title”, “Mark Price”, etc., that send a current **capture mode** to the overlay so it auto-fills label/context without `prompt()`.

---

## 8) Security & safety

- Keep the tool behind **admin auth**.
- **Strip CSP** only for the proxied page response used inside the iframe; do _not_ strip for your own app.
- Use `<iframe sandbox>` with the narrowest allowances that still let scripts run: `allow-scripts allow-same-origin` (add `allow-forms`/`allow-popups` only if necessary).
- Respect legal/ToS constraints when crawling; this tool is for configuration, not high-volume scraping.

---

## 9) Manual test plan

1. Start dev server, open `/inspector`.
2. Enter `https://example-broker.se/for-sale` (or any public listing page). Click **Load**.
3. Click **Start Inspect** → hover highlights should appear.
4. Click a card → enter label `card`.
5. Click title inside a card → label `listing title`.
6. Click price → label `listing price`.
7. Verify captures show up in the right panel.
8. Open **Recipe JSON** → confirm fields populated.
9. Click **Save** → JSON validates with Zod.

---

## 10) Future hooks (out of scope, but planned)

- **LLM draft**: send `{ url, captures }` plus the Recipe schema to an API route that calls your LLM provider to produce a refined recipe.
- **Persist/Load**: Save the Recipe in DynamoDB keyed by `OFFICE#...` and `RECIPE#version`.
- **Runner**: Run a local Playwright script that uses this recipe to extract Phase 1 data (cards + detail URLs).
- **Paginator tester**: small tool to try `param|link|button|infinite` strategies and report counts.
- **Fallback selectors**: allow primary + fallback selector arrays.

---

## 11) Troubleshooting notes

- If the iframe is blank: check the proxy route logs; some sites force-download or block non-HTML; verify `content-type`.
- If overlay doesn’t inject: likely CSP blocked external scripts. Ensure the proxy strips/rewrites CSP, or inline the script.
- If clicks navigate away: we `preventDefault()` in overlay click handler already; ensure it’s registered in **capture phase**.
- If highlighting is offset: page has transforms/zoom; consider using `outline` instead of overlay box or recompute with scroll offsets.

---

### Appendix A – Minimal CSS for admin

```css
/* globals.css */
html,
body {
  height: 100%;
}
textarea {
  tab-size: 2;
}
```

### Appendix B – Nice-to-haves

- Add **copy** buttons on captured selectors.
- Add **"Mark as"** buttons: Card / Title / Price / Image / Link / Next Page.
- Store **screenshot** of highlighted region (later with Playwright) for human review.
- Add **breadcrumbs** in overlay prompt (show DOM path preview).

---

**End of spec**
