import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "../config.js";
import { feed, onWinsChanged } from "./store.js";

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const WIDGET = fs
  .readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "widget.html"), "utf8")
  .replace("__POWERED_BY__", esc(config.winsPoweredBy));

// Anyone may read the feed (it's public social proof), from any site.
const OPEN = { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" };

/** Public base URL for embed codes: PUBLIC_URL, else the host the request came in on. */
function baseUrl(req) {
  if (config.publicUrl) return config.publicUrl;
  const proto = String(req.headers["x-forwarded-proto"] ?? "http").split(",")[0];
  return `${proto}://${req.headers.host}`;
}

// The two sizes: the compact phone-style column and the wide landing-page board.
export const SIZES = {
  wide: { maxWidth: 1181, height: 728 },
  compact: { maxWidth: 420, height: 600 },
};

const iframe = (src, { maxWidth, height }) =>
  `<iframe src="${src}" title="Ring the Bell — live agent wins" width="100%" height="${height}" frameborder="0" loading="lazy" style="max-width:${maxWidth}px;border-radius:12px;border:0;display:block;margin:0 auto;background:#0a0a0c;"></iframe>`;

export function embedCodes(base) {
  const src = `${base}/wins`;
  return {
    widgetUrl: src,
    wide: iframe(src, SIZES.wide),
    iframe: iframe(src, SIZES.compact),
    wideScript: `<script src="${base}/wins/embed.js" data-size="wide" async></script>`,
    script: `<script src="${base}/wins/embed.js" async></script>`,
  };
}

// Live stream: every open widget gets the new feed the moment a win lands.
const streams = new Set();
let pending = null;
onWinsChanged(() => {
  // A backfill writes many wins at once; send one update.
  clearTimeout(pending);
  pending = setTimeout(() => {
    const data = `data: ${JSON.stringify(feed({ limit: 50 }))}\n\n`;
    for (const res of streams) res.write(data);
  }, 150);
});
setInterval(() => {
  for (const res of streams) res.write(": ping\n\n");
}, 25000).unref();

function embedScript(base) {
  const src = JSON.stringify(`${base}/wins`);
  return `(function(){var s=document.currentScript;if(!s)return;var sizes=${JSON.stringify(SIZES)};
var z=sizes[s.getAttribute("data-size")]||sizes.compact;var h=parseInt(s.getAttribute("data-height"),10)||z.height;
var f=document.createElement("iframe");f.src=${src};f.title="Ring the Bell \\u2014 live agent wins";f.loading="lazy";f.setAttribute("frameborder","0");
f.style.cssText="width:100%;max-width:"+z.maxWidth+"px;height:"+h+"px;border:0;border-radius:12px;display:block;margin:0 auto;background:#0a0a0c;";
s.parentNode.insertBefore(f,s);})();\n`;
}

function embedPage(base) {
  const codes = embedCodes(base);
  const block = (label, code) => `<h2>${label}</h2><textarea readonly rows="4" onclick="this.select()">${esc(code)}</textarea>
<button onclick="navigator.clipboard.writeText(this.previousElementSibling.value);this.textContent='Copied ✓'">Copy</button>`;
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Ring the Bell — embed code</title>
<style>
body{margin:0;background:#0a0a0c;color:#e8e8ec;font:15px/1.5 system-ui,sans-serif}
main{max-width:1229px;margin:0 auto;padding:32px 24px}
.codes{display:grid;gap:8px 32px;grid-template-columns:repeat(auto-fit,minmax(320px,1fr))}
h1{font-size:22px;margin:0 0 6px}h2{font-size:14px;margin:22px 0 8px;color:#7a7a86;text-transform:uppercase;letter-spacing:.06em}
h3{font-size:16px;margin:40px 0 12px}
p{color:#a0a0aa;margin:0}textarea{width:100%;box-sizing:border-box;background:#141418;color:#e8e8ec;border:1px solid #1e1e24;border-radius:10px;padding:10px;font:12.5px/1.5 ui-monospace,monospace;resize:vertical}
button{margin-top:8px;background:#22c55e;color:#04150a;border:0;border-radius:8px;padding:8px 14px;font-weight:700;cursor:pointer}
a{color:#22c55e}
</style>
<main>
<h1>Ring the Bell — live wins widget</h1>
<p>Paste a code into any page builder (GHL: a <b>Custom HTML / Code</b> element; WordPress: a <b>Custom HTML</b> block; Webflow: an <b>Embed</b> element).
The widget picks its layout from the space it gets: wide with a leaderboard on big screens, a single column on phones.</p>
<div class="codes"><div>
${block("Wide — 1181 × 728 (iframe)", codes.wide)}
${block("Wide — script tag", codes.wideScript)}
</div><div>
${block("Compact — 420 × 600 (iframe)", codes.iframe)}
${block("Compact — script tag", codes.script)}
</div></div>
<h2>Links</h2>
<p>Widget: <a href="${esc(codes.widgetUrl)}" target="_blank">${esc(codes.widgetUrl)}</a> ·
Sample data: <a href="${esc(codes.widgetUrl)}?demo" target="_blank">?demo</a> ·
Data (JSON): <a href="${esc(base)}/wins/api" target="_blank">/wins/api</a></p>
<h3>Wide preview</h3>${codes.wide}
<h3>Compact preview</h3>${codes.iframe}
</main>`;
}

/** Routes under /wins. Returns true when it handled the request. */
export function handleWins(req, res, url) {
  if (!url.pathname.startsWith("/wins") || !["GET", "HEAD"].includes(req.method)) return false;
  const p = url.pathname.replace(/\/+$/, "") || "/";

  if (p === "/wins") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" });
    res.end(WIDGET);
    return true;
  }
  if (p === "/wins/api") {
    const limit = Math.min(50, Math.max(1, Number(url.searchParams.get("limit")) || 20));
    res.writeHead(200, { ...OPEN, "Content-Type": "application/json" });
    res.end(JSON.stringify(feed({ limit })));
    return true;
  }
  if (p === "/wins/stream") {
    res.writeHead(200, { ...OPEN, "Content-Type": "text/event-stream", Connection: "keep-alive", "X-Accel-Buffering": "no" });
    res.write(`retry: 5000\ndata: ${JSON.stringify(feed({ limit: 50 }))}\n\n`);
    streams.add(res);
    req.on("close", () => streams.delete(res));
    return true;
  }
  if (p === "/wins/embed.js") {
    res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "public, max-age=300", "Access-Control-Allow-Origin": "*" });
    res.end(embedScript(baseUrl(req)));
    return true;
  }
  if (p === "/wins/embed") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(embedPage(baseUrl(req)));
    return true;
  }
  return false;
}
