import { defineConfig, loadEnv, type Plugin } from "vite";

// Content Security Policy for the built admin (GitHub Pages cannot send
// headers, so it is a meta tag). Only this site's own scripts may run, and
// the page may only talk to Supabase and GitHub. Added at build time only,
// so `vite dev` (which needs its own websocket) keeps working.
function csp(supabaseUrl: string): Plugin {
  const supa = supabaseUrl.replace(/\/+$/, "");
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob: https:",
    "font-src 'self' data:",
    `connect-src 'self' ${supa} https://api.github.com https://raw.githubusercontent.com`,
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
  return {
    name: "admin-csp",
    apply: "build",
    transformIndexHtml: (html) =>
      html.replace("<head>", `<head>\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />\n    <meta name="referrer" content="no-referrer" />`),
  };
}

// Served at https://priyanshudebnath.me/admin/. The deploy workflow builds
// Hugo into ../public first, then this into ../public/admin.
export default defineConfig(({ mode }) => {
  // loadEnv also picks up VITE_* variables from the environment (the deploy workflow sets them).
  const env = loadEnv(mode, ".", "VITE_");
  return {
    base: "/admin/",
    plugins: [csp(env.VITE_SUPABASE_URL ?? "")],
    build: {
      outDir: "../public/admin",
      emptyOutDir: true,
      target: "es2022",
    },
  };
});
