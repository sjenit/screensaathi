# ScreenSaathi Chrome extension

Chrome (MV3) side panel that puts a voice support agent next to the customer's product tab.
The agent hears the customer, sees the page (page map + screenshots on change), points at buttons,
and changes the page only after the customer says yes. Wire protocol: `../../contracts/protocol.md`.

Stack: WXT + React 19 + TypeScript (strict), Vitest + happy-dom + Testing Library, pnpm.

## Run it

```bash
pnpm install          # also runs `wxt prepare` (generated types in .wxt/)
pnpm build            # -> .output/chrome-mv3
```

Load it in Chrome:

1. Open `chrome://extensions`, switch on **Developer mode**.
2. Click **Load unpacked** and pick `apps/extension/.output/chrome-mv3`.
3. Pin ScreenSaathi, open your ERPNext site (default `http://localhost:8090`), click the toolbar icon. The side panel opens.
4. Click **Call ERPNext support**. The first time, a tab opens to allow the microphone (side panels
   cannot show that prompt). Allow it; the call then starts by itself.

The agent must be running (`services/agent`, default `ws://localhost:8080`). Change the agent URL,
product name and **Works on these sites** with the gear icon in the side panel. **Open console** (panel footer) shows the product
team console from the agent REST API.

**Works on these sites** (default `http://localhost:8090`) is the
privacy fence. During a call the extension reads, screenshots and acts only on tabs whose origin is in
that list. On any other tab the agent gets the URL only (an empty page map), no screenshots, and every
command is refused with "ScreenSaathi is not allowed on this site". The panel shows a calm notice.
Switching tabs during a call also declines any pending page action (its element ids belong to the old tab).

Dev mode with hot reload: `pnpm dev` (opens a separate Chrome profile).

Release build for a deployed agent: set the defaults at build time, e.g.
`WXT_AGENT_URL=wss://<agent-host> WXT_ALLOWED_SITES=https://<your-erpnext> pnpm zip`. Users still paste the
access key in settings.

## Checks

```bash
pnpm compile   # tsc --noEmit (strict)
pnpm lint      # eslint
pnpm test      # vitest run
pnpm build     # wxt build
pnpm icons     # regenerate public/icon/*.png
```

## Who does what

| Part | Where | Job |
|---|---|---|
| Background service worker | `entrypoints/background.ts`, `lib/background/router.ts` | Opens the side panel on icon click; routes side panel requests to the content script; injects the content script into tabs opened before install; captures the visible tab (JPEG); tells the panel about tab switches and page loads. |
| Content script | `entrypoints/content.ts`, `lib/page/*` | Answers panel requests (`contentScript.ts`; a re-injected instance resumes watching). Builds the page map (`extract.ts`, stamps `data-ss-id`), watches SPA navigation + DOM changes (600 ms debounce), draws the highlight ring + tooltip in a shadow root, and runs approved steps React-safely (`actions.ts`). |
| Side panel | `entrypoints/sidepanel/`, `components/panel/` | The call UI: transcript, activity, sources, consent card, tickets, latency table (last / median / p90), mic meter, mute, end call, summary. |
| Call session | `lib/call/session.ts` (+ `useCall.ts`, `callReducer.ts`, `lib/allowedSites.ts`) | Wires mic -> socket, socket -> player, VAD + latency tracker, page maps/frames (allowed sites only), commands -> `command_result`, consent buttons, end-call flow (waits up to 10 s for `call_summary`; also ends the call when the panel closes). |
| Audio | `lib/audio/*`, `public/mic-worklet.js` | Mic capture (AudioWorklet -> 16 kHz int16 100 ms frames), 24 kHz gap-free player with instant flush, energy VAD. |
| Permission page | `entrypoints/permission/` | One-time microphone grant in a normal tab. |
| Console page | `entrypoints/console/`, `components/console/`, `lib/console/` | KPIs, calls, call detail (transcript, consent audit, metrics), friction reports. |

## Latency (measured in the panel)

- **Response**: local VAD end of speech (last voiced frame) -> first agent audio actually scheduled to
  play (includes the device output latency). Counted only when the agent was silent at speech end
  (checked at the last voiced frame, not when the VAD reports it). A consent button press drops the
  pending turn.
- **Interrupt stop**: speech start while the agent is playing -> playback silent, counted only when the
  server confirmed the barge-in with `interrupted`. Also includes the device output latency.
- Both are shown as last / median / p90 and sent to the agent as `metric` messages. Median and p90 are
  nearest-rank (`lib/call/latency.ts`); the console uses the same function.
