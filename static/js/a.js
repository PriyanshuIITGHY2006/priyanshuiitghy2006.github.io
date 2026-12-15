// Site analytics. Sends pageviews, visible time, scroll depth and a few
// clicks to the "site-pulse" edge function (supabase/functions/site-pulse). No
// cookies. A random visitor id and the current session live in
// localStorage; if storage is blocked the server falls back to a hash
// that changes every day.
//
// To stop counting your own visits on a browser, use the button in the
// admin's Analytics tab (it sets localStorage "_a_ignore").
(() => {
  const script = document.currentScript;
  const endpoint = script && script.dataset.endpoint;
  if (!endpoint) return;

  const SESSION_IDLE_MS = 30 * 60 * 1000;
  const HEARTBEAT_MS = 30 * 1000;
  const HEARTBEAT_MAX_MS = 30 * 60 * 1000;

  let store = null;
  try {
    localStorage.setItem("_a_t", "1");
    localStorage.removeItem("_a_t");
    store = localStorage;
  } catch (_) {}

  if (store && store.getItem("_a_ignore") === "1") return;

  const uuid = () =>
    crypto.randomUUID
      ? crypto.randomUUID()
      : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
          (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16));

  // Visitor
  let vid = null;
  if (store) {
    vid = store.getItem("_a_vid");
    if (!vid) {
      vid = uuid();
      store.setItem("_a_vid", vid);
    }
  }

  // Session: continues until 30 minutes pass with no activity.
  let sid;
  let newSession = true;
  if (store) {
    try {
      const s = JSON.parse(store.getItem("_a_ses") || "null");
      if (s && s.id && Date.now() - s.last < SESSION_IDLE_MS) {
        sid = s.id;
        newSession = false;
      }
    } catch (_) {}
  }
  if (!sid) sid = uuid();
  const touch = () => {
    if (store) store.setItem("_a_ses", JSON.stringify({ id: sid, last: Date.now() }));
  };

  const send = (msg) => {
    msg.vid = vid;
    msg.sid = sid;
    const body = JSON.stringify(msg);
    touch();
    try {
      if (navigator.sendBeacon && navigator.sendBeacon(endpoint, new Blob([body], { type: "text/plain" }))) return;
    } catch (_) {}
    fetch(endpoint, { method: "POST", body, keepalive: true, credentials: "omit", headers: { "Content-Type": "text/plain" } })
      .catch(() => {});
  };

  // Pageview
  const pvid = uuid();
  const bare = (h) => h.replace(/^www\./, "");
  const here = bare(location.host);
  let ref = "";
  let prev = "";
  try {
    if (document.referrer) {
      const r = new URL(document.referrer);
      if (bare(r.host) === here) prev = r.pathname;
      else ref = document.referrer;
    }
  } catch (_) {}
  const q = new URLSearchParams(location.search);
  send({
    t: "pv",
    ns: newSession,
    pvid,
    path: location.pathname,
    title: document.title,
    prev,
    ref,
    utm_source: q.get("utm_source") || q.get("ref") || "",
    utm_medium: q.get("utm_medium") || "",
    utm_campaign: q.get("utm_campaign") || "",
    screen: `${screen.width}x${screen.height}`,
    lang: navigator.language || "",
    tz: (Intl.DateTimeFormat().resolvedOptions().timeZone) || "",
  });

  // Visible time and scroll depth
  let maxScroll = 0;
  const measureScroll = () => {
    const doc = document.documentElement;
    const h = Math.max(doc.scrollHeight, document.body ? document.body.scrollHeight : 0);
    const seen = h <= innerHeight ? 100 : Math.round(((scrollY + innerHeight) / h) * 100);
    if (seen > maxScroll) maxScroll = Math.min(100, seen);
  };
  addEventListener("scroll", measureScroll, { passive: true });
  addEventListener("load", measureScroll);
  measureScroll();

  let visibleSince = document.visibilityState === "visible" ? Date.now() : null;
  let pending = 0;
  let totalSent = 0;
  let scrollSent = 0;
  const flush = () => {
    if (visibleSince !== null) {
      pending += Date.now() - visibleSince;
      visibleSince = document.visibilityState === "visible" ? Date.now() : null;
    }
    if (pending < 500 && maxScroll <= scrollSent) return;
    send({ t: "ping", pvid, ms: pending, scroll: maxScroll });
    scrollSent = maxScroll;
    totalSent += pending;
    pending = 0;
  };
  const timer = setInterval(() => {
    if (document.visibilityState !== "visible") return;
    if (totalSent > HEARTBEAT_MAX_MS) return clearInterval(timer);
    flush();
  }, HEARTBEAT_MS);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush();
    else visibleSince = Date.now();
  });
  addEventListener("pagehide", flush);

  // Events
  const ev = (name, label) => send({ t: "ev", name, label: String(label || "").slice(0, 500), path: location.pathname });
  const FILE_RE = /\.(pdf|zip|tex|txt|csv|png|jpe?g|webp|gif|svg|mp4|webm|mp3|ogg|wav)(\?|#|$)/i;

  document.addEventListener("click", (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t) return;
    if (t.closest(".copy-code")) {
      ev("copy_code", location.pathname);
      return;
    }
    const a = t.closest("a[href]");
    if (!a) return;
    let url;
    try {
      url = new URL(a.href, location.href);
    } catch (_) {
      return;
    }
    if (url.protocol === "mailto:") return ev("email_click", url.pathname);
    if (/\/resume\/cv\.pdf/.test(url.pathname)) return ev("resume_download", url.pathname.split("/").pop());
    if (a.closest(".share-buttons")) return ev("share", url.host.replace(/^www\./, ""));
    if (bare(url.host) !== here) return ev("outbound_click", url.host.replace(/^www\./, "") + url.pathname.replace(/\/$/, ""));
    if (FILE_RE.test(url.pathname)) return ev("file_open", decodeURIComponent(url.pathname));
  }, true);

  if (document.querySelector(".not-found")) ev("not_found", location.pathname);
})();
