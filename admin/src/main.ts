import "./admin.css";
import { mountAdmin } from "./admin";

// Never run inside a frame: another site could overlay the admin and trick
// clicks (clickjacking). GitHub Pages cannot send X-Frame-Options, so the
// page refuses to start and tries to break out instead.
if (window.top !== window.self) {
  document.body.innerHTML = "";
  try { window.top!.location.href = window.self.location.href; } catch { /* cross-origin parent */ }
} else {
  mountAdmin(document.querySelector<HTMLElement>("main")!);
}
