// Styles for the in-page highlight overlay (lives inside a closed-off shadow root).
export const OVERLAY_CSS = `
:host { all: initial; }
.layer { position: fixed; inset: 0; pointer-events: none; z-index: 2147483647; }
.ring, .flash {
  position: fixed; box-sizing: border-box; border-radius: 10px; pointer-events: none;
}
/* Blinks 3 times (fill + glow) so the eye finds it, then holds a steady glow with a soft pulse. */
.ring {
  border: 3px solid #0f766e;
  box-shadow: 0 0 0 2px #ffffff, 0 0 0 6px rgba(15, 118, 110, 0.35);
  animation: ss-blink 0.5s ease-in-out 3;
}
@keyframes ss-blink {
  0%, 100% { background: rgba(15, 118, 110, 0); box-shadow: 0 0 0 2px #ffffff, 0 0 0 6px rgba(15, 118, 110, 0.35); }
  50% { background: rgba(15, 118, 110, 0.28); box-shadow: 0 0 0 2px #ffffff, 0 0 0 14px rgba(15, 118, 110, 0.55); }
}
.ring::after {
  content: ''; position: absolute; inset: -3px; border-radius: 12px; border: 3px solid #0f766e;
  opacity: 0; animation: ss-pulse 1.6s ease-out 1.5s infinite;
}
@keyframes ss-pulse {
  from { transform: scale(1); opacity: 0.6; }
  to { transform: scale(1.12); opacity: 0; }
}
.flash { border: 2px solid #d97706; background: rgba(217, 119, 6, 0.12); animation: ss-fade 0.7s ease-out forwards; }
@keyframes ss-fade { to { opacity: 0; } }
/* One-line label beside the target; fades away after a few seconds (.faded). */
.tip {
  position: fixed; max-width: 220px; padding: 5px 10px; border-radius: 999px;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  background: #0f766e; color: #ffffff;
  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.25);
  font: 600 13px/1.4 Inter, "Noto Sans", "Noto Sans Devanagari", "Noto Sans Gujarati",
    system-ui, -apple-system, "Segoe UI", sans-serif;
  transition: opacity 0.6s ease;
}
.tip .dot {
  display: inline-block; width: 7px; height: 7px; margin-right: 6px; border-radius: 50%;
  background: #ffffff; vertical-align: 1px;
}
.tip.faded { opacity: 0; }
@media (prefers-reduced-motion: reduce) {
  .ring, .ring::after, .flash { animation: none; }
  .tip { transition: none; }
}
`;
