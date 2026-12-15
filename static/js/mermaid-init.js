// Renders ```mermaid blocks with the self-hosted copy in js/vendor (no CDN).
(() => {
  if (!window.mermaid) return;
  window.mermaid.initialize({ startOnLoad: false, theme: document.body.classList.contains("dark") ? "dark" : "neutral" });
  window.mermaid.run();
})();
