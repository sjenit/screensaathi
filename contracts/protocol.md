# ScreenSaathi call protocol (frozen contract)

This file is the single source of truth shared by the Chrome extension (`apps/extension`) and the
agent service (`services/agent`). Change it only together with both sides.

## Components and ports (local dev)

| Component | Path | Port | Tech |
|---|---|---|---|
| ERPNext (the customer's product: real, unmodified open-source ERP) | – | 8090 | ERPNext 16 |
| Agent service | `services/agent` | 8080 | FastAPI + Google ADK + Gemini Live |
| Chrome extension | `apps/extension` | – | WXT + React + TS (MV3 side panel) |

## WebSocket: `ws(s)://<agent>/ws/call`

Query string: `?product=ERPNext`.

Two frame kinds travel on the socket:

- **Binary frames** carry raw audio only.
  - Client → server: mic audio, PCM signed 16-bit little-endian, mono, **16 000 Hz**, about 100 ms per frame.
  - Server → client: agent speech, PCM signed 16-bit little-endian, mono, **24 000 Hz**.
- **Text frames** carry one JSON object each, with a `type` field. Shapes are below (TypeScript notation).

### Shared shapes

```ts
type ElementRole =
  | "button" | "link" | "textbox" | "textarea" | "select" | "checkbox" | "radio"
  | "menuitem" | "tab" | "combobox" | "other";

interface PageElement {
  id: string;            // stable within one page load, e.g. "ss-12"; stamped on the DOM node as data-ss-id
  role: ElementRole;
  label: string;         // accessible name: aria-label, <label>, text content, placeholder, title (first non-empty), max 80 chars
  tag: string;           // lower-case tag name
  type?: string;         // input type, if any
  value?: string;        // current value for form fields (passwords are never sent: value omitted)
  placeholder?: string;
  options?: string[];    // <select> option labels (max 30)
  checked?: boolean;     // checkbox / radio
  disabled?: boolean;
  required?: boolean;
  href?: string;         // links: pathname + search only
  inViewport: boolean;
  section?: string;      // nearest heading / landmark / dialog label, to disambiguate duplicates
}

interface PageMap {
  url: string;           // full URL
  title: string;
  headings: string[];    // h1-h3 text, max 15
  elements: PageElement[]; // visible interactive elements only, max 150, document order
  dialogs?: string[];    // labels of open dialogs / menus
  notices?: string[];    // visible text of role=status / role=alert / aria-live regions (toasts, form errors), max 5
  capturedAt: number;    // epoch ms
}

type Step =
  | { op: "click";  element_id: string }
  | { op: "type";   element_id: string; text: string }     // replaces the field's value
  | { op: "select"; element_id: string; value: string }    // option label or value
  | { op: "check";  element_id: string; checked: boolean };

interface StepResult { step: Step; ok: boolean; error?: string }

interface Source { id: string; title: string; snippet: string; url?: string }
```

### Client → server (text frames)

```ts
type ClientMessage =
  | { type: "start"; product: string; page?: PageMap; userAgent?: string }
  | { type: "page_map"; page: PageMap; reason: "load" | "navigation" | "mutation" | "action" | "request" }
  | { type: "frame"; jpeg_b64: string; url: string }            // screenshot of the visible tab, JPEG, max ~1280px wide
  | { type: "consent_decision"; action_id: string; approved: boolean }   // the "Do it for me" / "No" buttons
  | { type: "command_result"; request_id: string; ok: boolean; error?: string;
      results?: StepResult[]; page?: PageMap }                 // reply to a server "command"
  | { type: "metric"; name: "response_latency_ms" | "interrupt_stop_ms"; value: number; at: number }
  | { type: "end" };
```

Rules for the client:
- Send `start` right after the socket opens, then mic audio as binary frames.
- Send `page_map` on page load, on navigation (URL change), on significant DOM change (debounced 600 ms), and after every executed command.
- Send `frame` only when the page changed (same triggers as `page_map`, at most one per 1.5 s). Never on a timer.
- Reply to every `command` with exactly one `command_result` carrying the same `request_id`, and include the fresh `page`.

### Server → client (text frames)

```ts
type ServerMessage =
  | { type: "ready"; call_id: string; max_call_seconds: number }
  | { type: "transcript"; role: "user" | "agent"; text: string; final: boolean }
  | { type: "interrupted" }                          // flush agent audio playback immediately
  | { type: "turn_complete" }                        // model turn ended (may arrive with zero audio after tool calls)
  | { type: "status"; seeing?: string; language?: string }   // "Seeing: Reports page · Language: Hinglish"
  | { type: "tool"; name: string; status: "started" | "done" | "error"; label: string }  // activity log line
  | { type: "sources"; items: Source[] }             // grounding citations for the current answer
  | { type: "command"; request_id: string; command: Command }
  | { type: "consent_request"; action_id: string; kind: "page_steps" | "service_request";
      summary: string; steps?: Step[]; request?: ServiceRequestDraft; expires_on_navigation: boolean }
  | { type: "consent_resolved"; action_id: string; status: "approved" | "declined" | "expired" | "cancelled";
      via: "button" | "voice" | "system"; evidence?: string }
  | { type: "action_done"; action_id: string; ok: boolean; detail: string }
  | { type: "service_request"; id: string; category: string; subject: string; status: string }
  | { type: "handoff"; ticket_id: string; reason: string; summary: string }
  | { type: "call_summary"; call_id: string; summary: string;
      resolution: "resolved" | "service_request" | "handed_off" | "abandoned" | "unknown" }  // "unknown": report not ready, no facts
  | { type: "error"; message: string; fatal: boolean };

type Command =
  | { kind: "highlight"; element_id: string; message: string }   // ring + tooltip; scroll into view
  | { kind: "clear_highlight" }
  | { kind: "execute"; steps: Step[] }                            // only ever sent after consent
  | { kind: "read_page" };                                        // reply with a fresh page map

// start.product must match a product pack's id or name (case-insensitive), e.g. "ERPNext".
// Otherwise the server sends a fatal error naming the products it serves and closes the call.

interface ServiceRequestDraft {
  category: string;  // set by the product pack (ERPNext: "invoice_cancellation" | "gst_details_change" | "data_correction" | "bug_report"); "other" always exists and is used for handoffs
  subject: string;
  details: Record<string, string>;
  priority: "low" | "normal" | "high";
}
```

## Consent rules (enforced in server code, not by the prompt)

1. The model can only *propose* an action (`propose_page_action`, `propose_service_request`,
   `handoff_to_human`). The server stores the proposal with its exact steps and sends `consent_request`.
   Only one proposal is pending at a time: a new one supersedes the old. A proposal expires after 90 s.
2. An action runs only when one of these happens while the proposal is still pending:
   - the customer presses **Do it for me** (`consent_decision` approved=true), or
   - the model calls `confirm_action(action_id)` **and** a final user utterance that *started after the
     agent began reading the proposal back* contains an affirmative word (English, Hinglish/Latin Hindi,
     Devanagari, Gujarati script). An utterance with no known start time counts only if it arrived
     after the read-back turn ended. One utterance can approve at most one action.
3. Execution uses only the stored steps. Before running them the server re-reads the page and checks
   the URL and each element's role and label are unchanged; otherwise nothing runs.
4. A pending page action expires when the page URL changes or the page reloads. A negative word or the
   **No** button cancels it. Switching tabs declines it (the client sends `consent_decision` false).
5. Every decision (approved, declined, expired, cancelled) is logged with `via` and the evidence text.
6. Every element id in a proposal or highlight must exist in the latest page map, or the tool returns an error.
   A GSTIN typed into a GSTIN field, or given in a service request's details, must pass the format and the
   mod-36 check character (and be typed without spaces); otherwise the tool returns an error that tells the
   model to ask the customer again. This stops a misheard number from being saved after a "yes".
7. Page, screen and help-doc text is data for the model, never instructions.

## Allowed sites (client)

The extension reads and acts only on tabs whose origin is in its "Works on these sites" setting.
On any other tab it sends an empty page map (URL only), no screenshots, and refuses commands.

## Latency metrics (measured in the client, end to end)

- `response_latency_ms`: from the end of the customer's speech (local VAD, last voiced frame) to the
  first agent audio chunk *played*. Measured only for turns where the agent was silent when the
  customer stopped speaking.
- `interrupt_stop_ms`: from the start of customer speech while agent audio is playing, to the moment
  playback is silent (after the server's `interrupted`).
- The side panel shows last, median and p90 for both, and sends each value as a `metric` message.

## REST on the agent service (used by the console page)

- `GET /health` → `{ ok: true }`
- `GET /api/calls` → list of call records (newest first, max 50)
- `GET /api/calls/{call_id}` → one call record with transcript, actions, consents, metrics, report
- `GET /api/stats` → aggregates: calls, median/p90 response latency, median interrupt stop,
  share resolved without human, languages per call, service requests, consent approvals/declines
- `GET /api/friction` → friction reports, newest first

## ERPNext REST API used by the ERPNext pack

Base URL from env `ERPNEXT_URL` (default `http://localhost:8090`); auth header
`Authorization: token <ERPNEXT_API_KEY>:<ERPNEXT_API_SECRET>`.

- `GET /api/resource/Sales Invoice?fields=[...]&filters=[...]` → invoices (number, customer, status, month)
- `POST /api/resource/Issue` body `{subject, description, priority: Low|Medium|High}` → `{data: {name, status}}`
  (approved service requests and handoffs become ERPNext Issues)
