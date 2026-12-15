import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

// Receives one analytics message per request from static/js/a.js and hands
// it to public.analytics_ingest(). Deployed with verify_jwt = false because
// navigator.sendBeacon cannot send headers; this function does its own checks.
//
// What happens to the visitor's IP: it is used for a rate limit, for a geo
// lookup when a session starts, and (only for browsers that block storage)
// for a visitor hash with a salt that changes every day. It is never stored
// or logged.

const ALLOWED_ORIGINS = new Set(["https://priyanshudebnath.me", "https://www.priyanshudebnath.me"]);
const MAX_BODY = 4096;
const RATE_LIMIT_PER_MIN = 90;

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

function cors(origin: string | null): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": origin && ALLOWED_ORIGINS.has(origin) ? origin : "https://priyanshudebnath.me",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type",
    "Vary": "Origin",
  };
}

// ── Rate limit (per isolate, per IP, per minute) ───────────────────────────
const hits = new Map<string, { minute: number; n: number }>();
function rateLimited(ip: string): boolean {
  const minute = Math.floor(Date.now() / 60000);
  const h = hits.get(ip);
  if (!h || h.minute !== minute) {
    hits.set(ip, { minute, n: 1 });
    if (hits.size > 5000) hits.clear();
    return false;
  }
  h.n++;
  return h.n > RATE_LIMIT_PER_MIN;
}

// ── Bots ───────────────────────────────────────────────────────────────────
const BOT_RE =
  /bot|crawl|spider|slurp|bingpreview|facebookexternalhit|embedly|quora link preview|whatsapp|telegrambot|discordbot|slackbot|linkedinbot|twitterbot|pinterest|vkshare|w3c_validator|lighthouse|pagespeed|gtmetrix|headless|phantomjs|puppeteer|playwright|selenium|python-requests|python-urllib|curl\/|wget|httpclient|okhttp|go-http-client|java\/|axios|node-fetch|undici|uptime|monitor|preview|scan|check/i;

function isBot(ua: string): boolean {
  return !ua || ua.length < 20 || BOT_RE.test(ua);
}

// ── User agent → device / browser / OS ─────────────────────────────────────
function parseUA(ua: string): { device: string; browser: string; os: string } {
  let os = "Other";
  if (/windows nt/i.test(ua)) os = "Windows";
  else if (/iphone|ipod/i.test(ua)) os = "iOS";
  else if (/ipad/i.test(ua)) os = "iPadOS";
  else if (/android/i.test(ua)) os = "Android";
  else if (/cros/i.test(ua)) os = "ChromeOS";
  else if (/mac os x|macintosh/i.test(ua)) os = "macOS";
  else if (/linux/i.test(ua)) os = "Linux";

  let browser = "Other";
  if (/edg(e|a|ios)?\//i.test(ua)) browser = "Edge";
  else if (/opr\/|opera/i.test(ua)) browser = "Opera";
  else if (/samsungbrowser/i.test(ua)) browser = "Samsung Internet";
  else if (/brave/i.test(ua)) browser = "Brave";
  else if (/vivaldi/i.test(ua)) browser = "Vivaldi";
  else if (/firefox|fxios/i.test(ua)) browser = "Firefox";
  else if (/chrome|crios|chromium/i.test(ua)) browser = "Chrome";
  else if (/safari/i.test(ua)) browser = "Safari";

  let device = "desktop";
  if (/ipad|tablet|(android(?!.*mobile))/i.test(ua)) device = "tablet";
  else if (/mobi|iphone|ipod|android/i.test(ua)) device = "mobile";

  return { device, browser, os };
}

// ── Geo (only when a session starts) ───────────────────────────────────────
interface Geo { country_code?: string; country?: string; region?: string; city?: string; org?: string }

const regionNames = new Intl.DisplayNames(["en"], { type: "region" });

async function geoLookup(ip: string, headers: Headers): Promise<Geo> {
  // Use a country header from the platform if there is one.
  const cc = headers.get("cf-ipcountry") ?? headers.get("x-country-code") ?? headers.get("x-vercel-ip-country");
  const fromHeader: Geo = cc && /^[A-Z]{2}$/.test(cc) ? { country_code: cc, country: regionNames.of(cc) } : {};
  if (!ip || isPrivateIp(ip)) return fromHeader;
  try {
    const res = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}?fields=success,country,country_code,region,city,connection`, {
      signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) return fromHeader;
    const d = await res.json();
    if (!d.success) return fromHeader;
    return {
      country_code: d.country_code,
      country: d.country,
      region: d.region,
      city: d.city,
      org: d.connection?.org || d.connection?.isp,
    };
  } catch {
    return fromHeader;
  }
}

function isPrivateIp(ip: string): boolean {
  return /^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|fc|fd|fe80)/i.test(ip);
}

function clientIp(headers: Headers): string {
  const fwd = headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return headers.get("cf-connecting-ip") ?? headers.get("x-real-ip") ?? "";
}

// For browsers that block localStorage: an id that is stable for one day
// and cannot be turned back into the IP.
async function dailyHash(ip: string, ua: string): Promise<string> {
  const day = new Date().toISOString().slice(0, 10);
  const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const data = new TextEncoder().encode(`${secret}|${day}|${ip}|${ua}`);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return "h_" + Array.from(digest.slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VID_RE = /^[a-z0-9_-]{8,64}$/i;

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  const headers = cors(origin);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return new Response(null, { status: 405, headers });
  if (!origin || !ALLOWED_ORIGINS.has(origin)) return new Response(null, { status: 403, headers });

  const ua = req.headers.get("user-agent") ?? "";
  const ip = clientIp(req.headers);

  if (isBot(ua)) {
    await supabase.rpc("analytics_bot_hit");
    return new Response(null, { status: 204, headers });
  }
  if (rateLimited(ip || "unknown")) return new Response(null, { status: 429, headers });

  const text = await req.text();
  if (text.length > MAX_BODY) return new Response(null, { status: 413, headers });

  let p: Record<string, unknown>;
  try {
    p = JSON.parse(text);
  } catch {
    return new Response(null, { status: 400, headers });
  }
  if (typeof p !== "object" || p === null || !["pv", "ping", "ev"].includes(String(p.t))) {
    return new Response(null, { status: 400, headers });
  }
  if (!UUID_RE.test(String(p.sid))) return new Response(null, { status: 400, headers });
  if (p.t !== "ev" && !UUID_RE.test(String(p.pvid))) return new Response(null, { status: 400, headers });

  // Paths must be site paths and referrers http(s) URLs; anything else is
  // dropped so it can never be stored or rendered as a link.
  for (const k of ["path", "prev"]) {
    if (p[k] !== undefined && p[k] !== "" && !/^\/(?!\/)/.test(String(p[k]))) {
      if (k === "path") return new Response(null, { status: 400, headers });
      p[k] = "";
    }
  }
  if (typeof p.ref === "string" && p.ref && !/^https?:\/\//i.test(p.ref)) p.ref = "";

  if (typeof p.vid === "string" && VID_RE.test(p.vid)) {
    p.kind = "stored";
  } else {
    p.vid = await dailyHash(ip, ua);
    p.kind = "hashed";
  }

  let ctx: Record<string, unknown> = {};
  if (p.t === "pv") {
    ctx = { ...parseUA(ua) };
    if (p.ns === true) Object.assign(ctx, await geoLookup(ip, req.headers));
  }

  const { error } = await supabase.rpc("analytics_ingest", { p, ctx });
  if (error) {
    console.error("analytics_ingest failed", error.message);
    return new Response(null, { status: 500, headers });
  }
  return new Response(null, { status: 204, headers });
});
