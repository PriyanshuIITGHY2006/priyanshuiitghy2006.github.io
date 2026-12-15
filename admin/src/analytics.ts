// Analytics tab. Every number comes from the is_admin()-gated RPCs in
// supabase/migrations/20261215135617_analytics.sql; definitions of each
// count are documented there and repeated in the "How counts work" panel.
import { supabase } from "./supabase";
import { esc, errorText } from "./ui";

// ── Types ──────────────────────────────────────────────────────────────────
interface Totals {
  pageviews: number; unique_pageviews: number; sessions: number; visitors: number;
  new_visitors: number; returning_visitors: number; bounces: number;
  avg_session_ms: number; avg_time_on_page_ms: number; avg_scroll: number;
  events: number; bot_hits: number;
}
interface SeriesRow { bucket: string; pageviews: number; unique_pageviews: number; sessions: number; visitors: number }
interface BreakdownRow {
  key: string; pageviews: number; unique_pageviews: number; sessions: number; visitors: number;
  avg_time_ms: number | null; avg_scroll: number | null;
}
interface EventRow { name: string; label: string; total: number; visitors: number }
interface SessionRow {
  id: string; visitor_id: string; visitor_first_seen: string; visitor_sessions: number;
  started_at: string; last_seen_at: string; country_code: string | null; country: string | null;
  region: string | null; city: string | null; org: string | null; device: string | null;
  browser: string | null; os: string | null; screen: string | null; language: string | null;
  referrer_host: string | null; referrer: string | null; utm_source: string | null; utm_campaign: string | null;
  landing_path: string; exit_path: string; pageviews: number; engaged_ms: number; events: number; total_count: number;
}
interface LiveRow {
  session_id: string; visitor_id: string; last_seen_at: string; current_path: string; city: string | null;
  country: string | null; country_code: string | null; org: string | null; device: string | null;
  referrer_host: string | null; pageviews: number;
}

type View = "overview" | "log" | "live";
type RangeId = "today" | "yesterday" | "24h" | "7d" | "30d" | "90d" | "12m" | "custom";

const RANGES: { id: RangeId; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "24h", label: "Last 24 hours" },
  { id: "7d", label: "Last 7 days" },
  { id: "30d", label: "Last 30 days" },
  { id: "90d", label: "Last 90 days" },
  { id: "12m", label: "Last 12 months" },
  { id: "custom", label: "Custom…" },
];

const state = {
  view: "overview" as View,
  range: "7d" as RangeId,
  customFrom: "",
  customTo: "",
  logSearch: "",
  logPage: 0,
  dims: { pages: "page", sources: "referrer", locations: "country", tech: "device" } as Record<string, string>,
};

let liveTimer: number | undefined;

// ── Helpers ────────────────────────────────────────────────────────────────
function startOfDay(d: Date): Date { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }

function rangeBounds(): { from: Date; to: Date } {
  const now = new Date();
  const today = startOfDay(now);
  const day = 86400000;
  switch (state.range) {
    case "today": return { from: today, to: now };
    case "yesterday": return { from: new Date(today.getTime() - day), to: today };
    case "24h": return { from: new Date(now.getTime() - day), to: now };
    case "7d": return { from: new Date(today.getTime() - 6 * day), to: now };
    case "30d": return { from: new Date(today.getTime() - 29 * day), to: now };
    case "90d": return { from: new Date(today.getTime() - 89 * day), to: now };
    case "12m": return { from: new Date(today.getFullYear() - 1, today.getMonth(), today.getDate() + 1), to: now };
    case "custom": {
      const from = state.customFrom ? new Date(`${state.customFrom}T00:00:00`) : new Date(today.getTime() - 6 * day);
      const toDay = state.customTo ? new Date(`${state.customTo}T00:00:00`) : today;
      return { from, to: new Date(Math.min(toDay.getTime() + day, now.getTime())) };
    }
  }
}

const nf = new Intl.NumberFormat("en-IN");
const fmtNum = (n: number | null | undefined) => nf.format(Number(n ?? 0));

function fmtDur(ms: number | null | undefined): string {
  const s = Math.round(Number(ms ?? 0) / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

function fmtTime(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function ago(iso: string): string {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

function place(r: { city: string | null; region?: string | null; country: string | null }): string {
  return [r.city, r.country].filter(Boolean).join(", ") || "Unknown location";
}

function change(cur: number, prev: number, lowerIsBetter = false): string {
  if (!prev && !cur) return `<span class="an-delta">no change</span>`;
  if (!prev) return `<span class="an-delta">new</span>`;
  const pct = ((cur - prev) / prev) * 100;
  const good = lowerIsBetter ? pct < 0 : pct > 0;
  const sign = pct > 0 ? "+" : pct < 0 ? "−" : "";
  const cls = Math.abs(pct) < 0.5 ? "" : good ? "up" : "down";
  return `<span class="an-delta ${cls}">${sign}${Math.abs(pct).toFixed(Math.abs(pct) < 10 ? 1 : 0)}% vs previous</span>`;
}

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

function iso(d: Date): string { return d.toISOString(); }

// Paths, titles and referrers come from visitors, and anyone can send
// made-up values. Links are only built from a site path ("/...") or an
// http(s) URL, so a value like "javascript:..." never becomes a link.
const SITE = "https://priyanshudebnath.me";
function sitePathUrl(path: string): string | null {
  return /^\/(?!\/)/.test(path) ? SITE + path : null;
}
function externalUrl(u: string | null): string | null {
  if (!u) return null;
  try {
    const url = new URL(u);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

// ── Shell ──────────────────────────────────────────────────────────────────
export function renderAnalytics(el: HTMLElement): void {
  window.clearInterval(liveTimer);
  const ignoring = localStorage.getItem("_a_ignore") === "1";
  el.innerHTML = `
    <div class="an">
      <div class="an-bar">
        <nav class="tabs an-views">
          <button class="tab ${state.view === "overview" ? "active" : ""}" data-view="overview">Overview</button>
          <button class="tab ${state.view === "log" ? "active" : ""}" data-view="log">Visitor log</button>
          <button class="tab ${state.view === "live" ? "active" : ""}" data-view="live">Live</button>
        </nav>
        <div class="actions">
          <select id="an-range" aria-label="Date range" ${state.view === "live" ? "hidden" : ""}>
            ${RANGES.map((r) => `<option value="${r.id}" ${r.id === state.range ? "selected" : ""}>${esc(r.label)}</option>`).join("")}
          </select>
          <span id="an-custom" class="actions" ${state.range === "custom" && state.view !== "live" ? "" : "hidden"}>
            <input type="date" id="an-from" value="${esc(state.customFrom)}" aria-label="From"/>
            <input type="date" id="an-to" value="${esc(state.customTo)}" aria-label="To"/>
          </span>
          <button class="btn" id="an-refresh">Refresh</button>
        </div>
      </div>
      <div id="an-body"><p class="note">Loading…</p></div>
      <details class="card an-foot">
        <summary>Settings and how counts work</summary>
        <div class="an-help">
          <p><b>Pageviews</b>: every page load, refreshes included. <b>Unique pageviews</b>: a page counted once per session.
          <b>Sessions</b>: one sitting; a new one starts after 30 minutes without activity.
          <b>Unique visitors</b>: distinct browsers in the range. <b>New</b> visitors were first seen inside the range,
          <b>returning</b> ones before it. <b>Bounce</b>: a session with one page and under 10 seconds of attention.
          <b>Time on page</b> counts only while the tab is visible.</p>
          <p>Visitors are recognised by a random id kept in their browser. Browsers that block storage get an id
          that resets daily. Raw IP addresses are never stored; location comes from the IP when a session starts.
          Detailed rows are kept for 400 days, then rolled up into daily totals. Unique-visitor counts stay exact forever.</p>
          <p class="actions">
            <button class="btn" id="an-ignore">${ignoring ? "Count visits from this browser again" : "Don't count my visits from this browser"}</button>
            <span class="note" id="an-ignore-note">${ignoring ? "This browser is excluded." : "This browser is currently counted."}</span>
          </p>
          <p class="actions"><button class="btn danger" id="an-reset">Delete all analytics data</button></p>
        </div>
      </details>
    </div>`;

  el.querySelectorAll<HTMLButtonElement>("[data-view]").forEach((b) =>
    b.addEventListener("click", () => {
      state.view = b.dataset.view as View;
      renderAnalytics(el);
    }));

  const rangeSel = el.querySelector<HTMLSelectElement>("#an-range")!;
  const custom = el.querySelector<HTMLElement>("#an-custom")!;
  rangeSel.addEventListener("change", () => {
    state.range = rangeSel.value as RangeId;
    state.logPage = 0;
    custom.hidden = state.range !== "custom";
    if (state.range !== "custom") void loadView(el);
  });
  el.querySelector<HTMLInputElement>("#an-from")!.addEventListener("change", (e) => {
    state.customFrom = (e.target as HTMLInputElement).value; void loadView(el);
  });
  el.querySelector<HTMLInputElement>("#an-to")!.addEventListener("change", (e) => {
    state.customTo = (e.target as HTMLInputElement).value; void loadView(el);
  });
  el.querySelector("#an-refresh")!.addEventListener("click", () => void loadView(el));

  el.querySelector("#an-ignore")!.addEventListener("click", () => {
    if (localStorage.getItem("_a_ignore") === "1") localStorage.removeItem("_a_ignore");
    else localStorage.setItem("_a_ignore", "1");
    renderAnalytics(el);
  });
  el.querySelector("#an-reset")!.addEventListener("click", async () => {
    const { confirmDialog } = await import("./confirm-dialog");
    if (!(await confirmDialog("Delete every pageview, session, visitor and event? This cannot be undone.", "Delete all"))) return;
    try {
      await rpc("analytics_reset");
      void loadView(el);
    } catch (e) {
      alert(errorText(e));
    }
  });

  void loadView(el);
}

async function loadView(root: HTMLElement): Promise<void> {
  window.clearInterval(liveTimer);
  const body = root.querySelector<HTMLElement>("#an-body")!;
  try {
    if (state.view === "overview") await renderOverview(root, body);
    else if (state.view === "log") await renderLog(root, body);
    else await renderLive(body);
  } catch (e) {
    body.innerHTML = `<div class="status err">Could not load analytics: ${esc(errorText(e))}</div>`;
  }
}

// ── Overview ───────────────────────────────────────────────────────────────
const BREAKDOWNS: { id: string; title: string; dims: { id: string; label: string }[] }[] = [
  { id: "pages", title: "Pages", dims: [
    { id: "page", label: "All pages" }, { id: "entry", label: "Entry pages" }, { id: "exit", label: "Exit pages" }] },
  { id: "sources", title: "Sources", dims: [
    { id: "referrer", label: "Referrers" }, { id: "utm_source", label: "UTM source" },
    { id: "utm_medium", label: "UTM medium" }, { id: "utm_campaign", label: "UTM campaign" }] },
  { id: "locations", title: "Locations", dims: [
    { id: "country", label: "Countries" }, { id: "region", label: "Regions" }, { id: "city", label: "Cities" },
    { id: "org", label: "Networks" }] },
  { id: "tech", title: "Devices", dims: [
    { id: "device", label: "Device" }, { id: "browser", label: "Browser" }, { id: "os", label: "OS" },
    { id: "screen", label: "Screen" }, { id: "language", label: "Language" }] },
];

async function renderOverview(root: HTMLElement, body: HTMLElement): Promise<void> {
  const { from, to } = rangeBounds();
  const bucket = to.getTime() - from.getTime() <= 2 * 86400000 ? "hour" : "day";
  const [ov, series, events] = await Promise.all([
    rpc<{ current: Totals; previous: Totals }>("analytics_overview", { p_from: iso(from), p_to: iso(to) }),
    rpc<SeriesRow[]>("analytics_timeseries", { p_from: iso(from), p_to: iso(to), p_bucket: bucket }),
    rpc<EventRow[]>("analytics_event_summary", { p_from: iso(from), p_to: iso(to) }),
  ]);
  const c = ov.current, p = ov.previous;
  const bounceRate = (t: Totals) => (t.sessions ? (t.bounces / t.sessions) * 100 : 0);
  const pps = (t: Totals) => (t.sessions ? t.pageviews / t.sessions : 0);

  const tiles: { label: string; value: string; delta: string; hint: string }[] = [
    { label: "Unique visitors", value: fmtNum(c.visitors), delta: change(c.visitors, p.visitors), hint: "Distinct browsers" },
    { label: "Pageviews", value: fmtNum(c.pageviews), delta: change(c.pageviews, p.pageviews), hint: "Every page load" },
    { label: "Unique pageviews", value: fmtNum(c.unique_pageviews), delta: change(c.unique_pageviews, p.unique_pageviews), hint: "Once per page per session" },
    { label: "Sessions", value: fmtNum(c.sessions), delta: change(c.sessions, p.sessions), hint: "Visits; 30 min idle ends one" },
    { label: "New visitors", value: fmtNum(c.new_visitors), delta: change(c.new_visitors, p.new_visitors), hint: "First seen in this range" },
    { label: "Returning visitors", value: fmtNum(c.returning_visitors), delta: change(c.returning_visitors, p.returning_visitors), hint: "Seen before this range" },
    { label: "Bounce rate", value: `${bounceRate(c).toFixed(0)}%`, delta: change(bounceRate(c), bounceRate(p), true), hint: "One page, under 10 s" },
    { label: "Pages per session", value: pps(c).toFixed(2), delta: change(pps(c), pps(p)), hint: "Pageviews ÷ sessions" },
    { label: "Avg. session", value: fmtDur(c.avg_session_ms), delta: change(c.avg_session_ms, p.avg_session_ms), hint: "Visible time per session" },
    { label: "Avg. time on page", value: fmtDur(c.avg_time_on_page_ms), delta: change(c.avg_time_on_page_ms, p.avg_time_on_page_ms), hint: "Visible time per page" },
    { label: "Avg. scroll depth", value: `${c.avg_scroll}%`, delta: change(c.avg_scroll, p.avg_scroll), hint: "How far down pages are read" },
    { label: "Events", value: fmtNum(c.events), delta: change(c.events, p.events), hint: "Clicks, downloads, copies" },
    { label: "Bots blocked", value: fmtNum(c.bot_hits), delta: "", hint: "Not included in any count" },
  ];

  body.innerHTML = `
    <section class="an-tiles">
      ${tiles.map((t) => `
        <div class="card an-tile" title="${esc(t.hint)}">
          <div class="an-tile-label">${esc(t.label)}</div>
          <div class="an-tile-value">${t.value}</div>
          ${t.delta}
        </div>`).join("")}
    </section>
    <section class="card">
      <div class="an-head"><h3>Traffic</h3><span class="note">${bucket === "hour" ? "Per hour" : "Per day"}</span></div>
      <div id="an-chart"></div>
      <details class="an-table-toggle"><summary>Show as table</summary>
        <div class="table-wrap"><table>
          <thead><tr><th>${bucket === "hour" ? "Hour" : "Day"}</th><th class="num">Visitors</th><th class="num">Pageviews</th><th class="num">Unique pageviews</th><th class="num">Sessions</th></tr></thead>
          <tbody>${series.slice().reverse().map((r) => `<tr><td class="nowrap">${esc(bucketLabel(r.bucket, bucket))}</td><td class="num">${fmtNum(r.visitors)}</td><td class="num">${fmtNum(r.pageviews)}</td><td class="num">${fmtNum(r.unique_pageviews)}</td><td class="num">${fmtNum(r.sessions)}</td></tr>`).join("")}</tbody>
        </table></div>
      </details>
    </section>
    <div class="an-grid">
      ${BREAKDOWNS.map((b) => `
        <section class="card an-break" data-break="${b.id}">
          <div class="an-head">
            <h3>${esc(b.title)}</h3>
            <div class="an-dims">${b.dims.map((d) => `<button class="an-dim ${state.dims[b.id] === d.id ? "active" : ""}" data-dim="${d.id}">${esc(d.label)}</button>`).join("")}</div>
          </div>
          <div class="an-break-body"><p class="note">Loading…</p></div>
        </section>`).join("")}
    </div>
    <section class="card">
      <h3>Events</h3>
      ${renderEvents(events)}
    </section>`;

  drawChart(body.querySelector<HTMLElement>("#an-chart")!, series, bucket);

  body.querySelectorAll<HTMLElement>(".an-break").forEach((card) => {
    const id = card.dataset.break!;
    card.querySelectorAll<HTMLButtonElement>(".an-dim").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.dims[id] = btn.dataset.dim!;
        card.querySelectorAll(".an-dim").forEach((x) => x.classList.toggle("active", x === btn));
        void loadBreakdown(root, card, from, to);
      }));
    void loadBreakdown(root, card, from, to);
  });
}

function bucketLabel(b: string, unit: string): string {
  const d = new Date(b);
  return unit === "hour"
    ? d.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
}

async function loadBreakdown(root: HTMLElement, card: HTMLElement, from: Date, to: Date): Promise<void> {
  const id = card.dataset.break!;
  const dim = state.dims[id];
  const slot = card.querySelector<HTMLElement>(".an-break-body")!;
  slot.innerHTML = `<p class="note">Loading…</p>`;
  let rows: BreakdownRow[];
  try {
    rows = await rpc<BreakdownRow[]>("analytics_breakdown", { p_from: iso(from), p_to: iso(to), p_dim: dim, p_limit: 100 });
  } catch (e) {
    slot.innerHTML = `<div class="status err">${esc(errorText(e))}</div>`;
    return;
  }
  if (!rows.length) {
    slot.innerHTML = `<p class="note">No data in this range.</p>`;
    return;
  }
  const isPage = ["page", "entry", "exit"].includes(dim);
  const max = Math.max(...rows.map((r) => Number(r.visitors)), 1);
  slot.innerHTML = `
    <div class="table-wrap an-scroll"><table class="an-table">
      <thead><tr>
        <th>${esc(dimLabel(dim))}</th>
        <th class="num" title="Distinct visitors">Visitors</th>
        <th class="num" title="Every page load">Views</th>
        <th class="num" title="Once per page per session">Unique</th>
        <th class="num" title="Sessions">Sessions</th>
        ${isPage ? `<th class="num" title="Average visible time">Time</th><th class="num" title="Average scroll depth">Scroll</th>` : ""}
      </tr></thead>
      <tbody>${rows.map((r) => `
        <tr class="an-row" data-key="${esc(r.key)}" title="Show these visits in the visitor log">
          <td class="an-key"><span class="an-barfill" style="width:${(Number(r.visitors) / max) * 100}%"></span><span class="truncate">${esc(r.key)}</span></td>
          <td class="num">${fmtNum(r.visitors)}</td>
          <td class="num">${fmtNum(r.pageviews)}</td>
          <td class="num">${fmtNum(r.unique_pageviews)}</td>
          <td class="num">${fmtNum(r.sessions)}</td>
          ${isPage ? `<td class="num">${r.avg_time_ms ? fmtDur(r.avg_time_ms) : "–"}</td><td class="num">${r.avg_scroll ?? 0}%</td>` : ""}
        </tr>`).join("")}</tbody>
    </table></div>`;

  slot.querySelectorAll<HTMLElement>(".an-row").forEach((tr) =>
    tr.addEventListener("click", () => {
      const key = tr.dataset.key ?? "";
      if (key === "(unknown)" || key === "direct") return;
      // Region and city keys are "City, Country"; search by the first part.
      state.logSearch = ["city", "region"].includes(dim) ? key.split(",")[0] : key;
      state.logPage = 0;
      state.view = "log";
      renderAnalytics(root.closest<HTMLElement>("#content") ?? root);
    }));
}

function dimLabel(dim: string): string {
  for (const b of BREAKDOWNS) for (const d of b.dims) if (d.id === dim) return d.label;
  return dim;
}

const EVENT_LABELS: Record<string, string> = {
  resume_download: "Resume downloads",
  outbound_click: "Outbound link clicks",
  file_open: "Files opened",
  copy_code: "Code copied",
  share: "Shares",
  email_click: "Email link clicks",
  not_found: "404 pages hit",
};

function renderEvents(rows: EventRow[]): string {
  if (!rows.length) return `<p class="note">No events in this range.</p>`;
  const groups = new Map<string, EventRow[]>();
  for (const r of rows) {
    if (!groups.has(r.name)) groups.set(r.name, []);
    groups.get(r.name)!.push(r);
  }
  return `<div class="an-events">${[...groups.entries()].map(([name, list]) => {
    const total = list.reduce((s, r) => s + Number(r.total), 0);
    return `
      <details class="an-event">
        <summary>
          <span>${esc(EVENT_LABELS[name] ?? name)}</span>
          <span class="an-event-n"><b>${fmtNum(total)}</b> total</span>
        </summary>
        <div class="table-wrap"><table class="an-table">
          <thead><tr><th>What</th><th class="num">Total</th><th class="num">Unique visitors</th></tr></thead>
          <tbody>${list.map((r) => `<tr><td class="truncate">${esc(r.label || "–")}</td><td class="num">${fmtNum(r.total)}</td><td class="num">${fmtNum(r.visitors)}</td></tr>`).join("")}</tbody>
        </table></div>
      </details>`;
  }).join("")}</div>
  <p class="note">Unique visitors per event type can overlap between rows, so they are shown per row only.</p>`;
}

// ── Chart ──────────────────────────────────────────────────────────────────
// Visitors and pageviews share one count axis. Crosshair + tooltip on hover.
function drawChart(slot: HTMLElement, rows: SeriesRow[], unit: string): void {
  if (!rows.length) {
    slot.innerHTML = `<p class="note">No data.</p>`;
    return;
  }
  const W = 900, H = 260, L = 44, R = 16, T = 16, B = 28;
  const series = [
    { key: "visitors" as const, label: "Visitors", cls: "s1" },
    { key: "pageviews" as const, label: "Pageviews", cls: "s2" },
  ];
  const maxY = Math.max(1, ...rows.map((r) => Math.max(Number(r.visitors), Number(r.pageviews))));
  const niceMax = niceCeil(maxY);
  const x = (i: number) => L + (rows.length === 1 ? (W - L - R) / 2 : (i / (rows.length - 1)) * (W - L - R));
  const y = (v: number) => T + (1 - v / niceMax) * (H - T - B);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(niceMax * f));
  const labelEvery = Math.max(1, Math.ceil(rows.length / 8));
  const shortLabel = (b: string) => {
    const d = new Date(b);
    return unit === "hour"
      ? d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })
      : d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  };

  slot.innerHTML = `
    <div class="an-legend">${series.map((s) => `<span><i class="an-swatch ${s.cls}"></i>${s.label}</span>`).join("")}</div>
    <div class="an-chart-wrap">
      <svg viewBox="0 0 ${W} ${H}" class="an-chart" role="img" aria-label="Visitors and pageviews over time">
        ${ticks.map((t) => `<line class="an-grid-line" x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}"/><text class="an-axis" x="${L - 8}" y="${y(t) + 4}" text-anchor="end">${fmtNum(t)}</text>`).join("")}
        ${rows.map((r, i) => (i % labelEvery === 0 ? `<text class="an-axis" x="${x(i)}" y="${H - 8}" text-anchor="middle">${esc(shortLabel(r.bucket))}</text>` : "")).join("")}
        ${series.map((s) => `<path class="an-line ${s.cls}" d="${rows.map((r, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(Number(r[s.key])).toFixed(1)}`).join("")}"/>`).join("")}
        <line class="an-cross" id="an-cross" y1="${T}" y2="${H - B}" visibility="hidden"/>
        ${series.map((s) => `<circle class="an-dot ${s.cls}" r="4.5" visibility="hidden"/>`).join("")}
        <rect class="an-hit" x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}"/>
      </svg>
      <div class="an-tip" hidden></div>
    </div>`;

  const svg = slot.querySelector("svg")!;
  const hit = slot.querySelector<SVGRectElement>(".an-hit")!;
  const cross = slot.querySelector<SVGLineElement>("#an-cross")!;
  const dots = [...slot.querySelectorAll<SVGCircleElement>(".an-dot")];
  const tip = slot.querySelector<HTMLElement>(".an-tip")!;

  const show = (clientX: number) => {
    const box = svg.getBoundingClientRect();
    const sx = ((clientX - box.left) / box.width) * W;
    const i = rows.length === 1 ? 0 : Math.max(0, Math.min(rows.length - 1, Math.round(((sx - L) / (W - L - R)) * (rows.length - 1))));
    const r = rows[i];
    cross.setAttribute("x1", String(x(i)));
    cross.setAttribute("x2", String(x(i)));
    cross.setAttribute("visibility", "visible");
    series.forEach((s, k) => {
      dots[k].setAttribute("cx", String(x(i)));
      dots[k].setAttribute("cy", String(y(Number(r[s.key]))));
      dots[k].setAttribute("visibility", "visible");
    });
    tip.innerHTML = `<b>${esc(bucketLabel(r.bucket, unit))}</b>
      <div><i class="an-swatch s1"></i>Visitors <b>${fmtNum(r.visitors)}</b></div>
      <div><i class="an-swatch s2"></i>Pageviews <b>${fmtNum(r.pageviews)}</b></div>
      <div class="an-tip-sub">Unique pageviews ${fmtNum(r.unique_pageviews)} · Sessions ${fmtNum(r.sessions)}</div>`;
    tip.hidden = false;
    const px = (x(i) / W) * box.width;
    tip.style.left = `${Math.min(Math.max(px + 12, 0), box.width - tip.offsetWidth)}px`;
    if (px + 12 + tip.offsetWidth > box.width) tip.style.left = `${Math.max(0, px - tip.offsetWidth - 12)}px`;
  };
  const hide = () => {
    cross.setAttribute("visibility", "hidden");
    dots.forEach((d) => d.setAttribute("visibility", "hidden"));
    tip.hidden = true;
  };
  hit.addEventListener("pointermove", (e) => show(e.clientX));
  hit.addEventListener("pointerdown", (e) => show(e.clientX));
  hit.addEventListener("pointerleave", hide);
}

function niceCeil(v: number): number {
  if (v <= 4) return 4;
  const mag = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * mag >= v) return Math.ceil((m * mag) / 4) * 4;
  return v;
}

// A session is the visitor's first if it started when they were first seen.
function isFirstVisit(r: SessionRow): boolean {
  return new Date(r.started_at).getTime() - new Date(r.visitor_first_seen).getTime() < 2000;
}

// ── Visitor log ────────────────────────────────────────────────────────────
const PAGE_SIZE = 50;

async function renderLog(root: HTMLElement, body: HTMLElement): Promise<void> {
  const { from, to } = rangeBounds();
  const rows = await rpc<SessionRow[]>("analytics_sessions_list", {
    p_from: iso(from), p_to: iso(to), p_limit: PAGE_SIZE, p_offset: state.logPage * PAGE_SIZE,
    p_search: state.logSearch || null,
  });
  const total = rows[0]?.total_count ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  body.innerHTML = `
    <section class="card">
      <div class="an-head">
        <h3>Visitor log</h3>
        <span class="note">${fmtNum(total)} session${total === 1 ? "" : "s"}</span>
      </div>
      <form class="inline an-search" id="an-search">
        <input type="search" id="an-q" placeholder="Search city, country, network, referrer, page or visitor id" value="${esc(state.logSearch)}"/>
        <button class="btn" type="submit">Search</button>
        ${state.logSearch ? `<button class="btn" type="button" id="an-clear">Clear</button>` : ""}
      </form>
      ${rows.length ? `
      <div class="an-log">
        ${rows.map((r) => `
          <details class="an-visit" data-id="${r.id}" data-visitor="${esc(r.visitor_id)}">
            <summary>
              <div class="an-visit-main">
                <span class="an-visit-where">${esc(place(r))}${r.org ? ` <span class="note">· ${esc(r.org)}</span>` : ""}</span>
                <span class="note">${esc(fmtTime(r.started_at))} · ${esc(ago(r.last_seen_at))}</span>
              </div>
              <div class="an-visit-meta">
                ${isFirstVisit(r) ? `<span class="tag">New visitor</span>` : `<span class="tag">Returning visitor</span>`}
                ${r.visitor_sessions > 1 ? `<span class="tag">${r.visitor_sessions} visits total</span>` : ""}
                <span class="tag">${esc(r.device ?? "?")}</span>
                <span class="tag">${esc([r.browser, r.os].filter(Boolean).join(" / ") || "?")}</span>
                <span class="tag">from ${esc(r.utm_source ? `${r.utm_source} (utm)` : r.referrer_host ?? "direct")}</span>
                <span class="tag">${r.pageviews} page${r.pageviews === 1 ? "" : "s"}</span>
                <span class="tag">${fmtDur(r.engaged_ms)}</span>
                ${Number(r.events) ? `<span class="tag">${r.events} event${Number(r.events) === 1 ? "" : "s"}</span>` : ""}
              </div>
              <div class="note truncate">${esc(r.landing_path)}${r.exit_path !== r.landing_path ? ` → … → ${esc(r.exit_path)}` : ""}</div>
            </summary>
            <div class="an-journey"><p class="note">Loading…</p></div>
          </details>`).join("")}
      </div>
      <div class="actions an-pager">
        <button class="btn" id="an-prev" ${state.logPage === 0 ? "disabled" : ""}>Newer</button>
        <span class="note">Page ${state.logPage + 1} of ${pages}</span>
        <button class="btn" id="an-next" ${state.logPage + 1 >= pages ? "disabled" : ""}>Older</button>
      </div>` : `<p class="note">No visits match.</p>`}
    </section>`;

  body.querySelector<HTMLFormElement>("#an-search")!.addEventListener("submit", (e) => {
    e.preventDefault();
    state.logSearch = body.querySelector<HTMLInputElement>("#an-q")!.value.trim();
    state.logPage = 0;
    void loadView(root);
  });
  body.querySelector("#an-clear")?.addEventListener("click", () => {
    state.logSearch = "";
    state.logPage = 0;
    void loadView(root);
  });
  body.querySelector("#an-prev")?.addEventListener("click", () => { state.logPage--; void loadView(root); });
  body.querySelector("#an-next")?.addEventListener("click", () => { state.logPage++; void loadView(root); });

  body.querySelectorAll<HTMLDetailsElement>(".an-visit").forEach((d) => {
    d.addEventListener("toggle", () => {
      if (d.open && !d.dataset.loaded) {
        d.dataset.loaded = "1";
        void loadJourney(root, d, rows.find((r) => r.id === d.dataset.id)!);
      }
    });
  });
}

async function loadJourney(root: HTMLElement, d: HTMLDetailsElement, s: SessionRow): Promise<void> {
  const slot = d.querySelector<HTMLElement>(".an-journey")!;
  try {
    const detail = await rpc<{
      pageviews: { ts: string; path: string; title: string | null; duration_ms: number; max_scroll: number }[];
      events: { ts: string; name: string; label: string | null; path: string | null }[];
    }>("analytics_session_detail", { p_session: s.id });
    const steps = [
      ...detail.pageviews.map((p) => ({ ts: p.ts, html: `
        <span class="an-step-kind">Viewed</span>
        <span>${sitePathUrl(p.path) ? `<a href="${esc(sitePathUrl(p.path)!)}" target="_blank" rel="noopener noreferrer">${esc(p.title || p.path)}</a>` : esc(p.title || p.path)}
        <span class="note">${esc(p.path)}</span></span>
        <span class="note nowrap">${fmtDur(p.duration_ms)} · ${p.max_scroll}% scrolled</span>` })),
      ...detail.events.map((e) => ({ ts: e.ts, html: `
        <span class="an-step-kind ev">${esc(EVENT_LABELS[e.name] ?? e.name)}</span>
        <span class="truncate">${esc(e.label ?? "")}</span><span></span>` })),
    ].sort((a, b) => a.ts.localeCompare(b.ts));

    slot.innerHTML = `
      <dl class="an-facts">
        <dt>Location</dt><dd>${esc([s.city, s.region, s.country].filter(Boolean).join(", ") || "Unknown")}</dd>
        <dt>Network</dt><dd>${esc(s.org ?? "Unknown")}</dd>
        <dt>Device</dt><dd>${esc([s.device, s.os, s.browser, s.screen].filter(Boolean).join(" · "))}</dd>
        <dt>Language</dt><dd>${esc(s.language ?? "?")}</dd>
        <dt>Came from</dt><dd>${externalUrl(s.referrer) ? `<a href="${esc(externalUrl(s.referrer)!)}" target="_blank" rel="noopener noreferrer">${esc(s.referrer!)}</a>` : s.referrer ? esc(s.referrer) : "Direct / unknown"}${s.utm_source ? ` · utm: ${esc([s.utm_source, s.utm_campaign].filter(Boolean).join(" / "))}` : ""}</dd>
        <dt>Visitor</dt><dd><code>${esc(s.visitor_id.slice(0, 12))}</code> · first seen ${esc(fmtTime(s.visitor_first_seen))} · ${s.visitor_sessions} visit${s.visitor_sessions === 1 ? "" : "s"} total
          ${s.visitor_sessions > 1 ? ` · <button class="btn an-all" type="button">Show all their visits</button>` : ""}</dd>
      </dl>
      <ol class="an-steps">${steps.map((st) => `<li><span class="note nowrap">${esc(new Date(st.ts).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" }))}</span>${st.html}</li>`).join("")}</ol>`;

    slot.querySelector(".an-all")?.addEventListener("click", () => {
      state.logSearch = s.visitor_id;
      state.logPage = 0;
      state.range = "12m";
      renderAnalytics(root.closest<HTMLElement>("#content") ?? root);
    });
  } catch (e) {
    slot.innerHTML = `<div class="status err">${esc(errorText(e))}</div>`;
  }
}

// ── Live ───────────────────────────────────────────────────────────────────
async function renderLive(body: HTMLElement): Promise<void> {
  const draw = async () => {
    const rows = await rpc<LiveRow[]>("analytics_live");
    body.innerHTML = `
      <section class="card">
        <div class="an-head">
          <h3><span class="an-live-dot"></span>${rows.length} on the site now</h3>
          <span class="note">Active in the last 5 minutes · updates every 15 s</span>
        </div>
        ${rows.length ? `<div class="table-wrap"><table class="an-table">
          <thead><tr><th>Current page</th><th>Location</th><th>Network</th><th>Device</th><th>From</th><th class="num">Pages</th><th>Last active</th></tr></thead>
          <tbody>${rows.map((r) => `<tr>
            <td class="truncate">${esc(r.current_path)}</td>
            <td>${esc(place(r))}</td>
            <td class="truncate">${esc(r.org ?? "–")}</td>
            <td>${esc(r.device ?? "–")}</td>
            <td>${esc(r.referrer_host ?? "direct")}</td>
            <td class="num">${r.pageviews}</td>
            <td class="nowrap">${esc(ago(r.last_seen_at))}</td>
          </tr>`).join("")}</tbody>
        </table></div>` : `<p class="note">Nobody right now.</p>`}
      </section>`;
  };
  await draw();
  liveTimer = window.setInterval(() => {
    if (!body.isConnected) return window.clearInterval(liveTimer);
    void draw().catch(() => {});
  }, 15000);
}
