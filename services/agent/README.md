# ScreenSaathi agent service

This service is the voice agent behind the ScreenSaathi Chrome extension. It runs Gemini Live
(native audio) through Google ADK 2.16, reads the customer's page in a supported product, answers
from that product's help articles, and acts on the page only after the customer agrees. The extension talks to it over
`WS /ws/call` as defined in [`contracts/protocol.md`](../../contracts/protocol.md).

## Core and product packs

The service has two halves. They never mix:

| Folder | What it is | Knows about a specific product? |
|---|---|---|
| `app/` | **Core.** Voice call, screen reading, highlight, consent, actions, tickets, reports | No. A test fails if a product name appears here |
| `products/<id>/` | **Product pack.** One folder per product: description, prompt rules, help docs, record lookups, field checks, request categories, ticket backend | Yes, only its own |

At startup the core loads every pack in `products/` (or only those in `PRODUCTS`). Each call
picks a pack by the product name in the extension's `start` message. An unknown name ends the
call with a clear error. To add a product, see [`products/README.md`](products/README.md).

## Who does what

| Actor | Responsibility |
|---|---|
| Chrome extension | Streams mic audio and page maps, runs commands on the page, plays agent audio |
| `call_handler.py` | Owns the socket: routes client messages, enforces the call time limit, sends `call_summary` |
| `live.py` | Feeds audio, frames and `[SYSTEM EVENT]` text to Gemini Live; turns ADK events into protocol messages |
| Gemini Live (`gemini-3.8-live`, asia-south1) | Hears, speaks and decides which tool to call |
| `tools.py` | The 8 core tools the model can call (read_screen, search_docs, highlight, propose_*, confirm/cancel, handoff_to_human), plus any tools the product pack adds (ERPNext: lookup_invoices). `handoff_to_human` only proposes a high-priority ticket; it is filed after consent |
| `product.py` | The pack interface (`ProductPack`) and the loader that finds packs in `products/` |
| `consent.py` + `consent_words.py` | Decide in code whether the customer really said yes or no; keep the audit log |
| `actions.py` | Runs an approved proposal exactly once, with only the stored steps |
| `knowledge/` | Embeds the help articles (`text-multilingual-embedding-002`) and finds the best ones |
| `reports.py` + `finish.py` | After the call, `gemini-3.5-flash` writes the customer summary and the friction report |
| `store.py` | Saves calls, consents, service requests and friction reports (memory or Firestore) |

## How a "do it for me" request flows

1. **Customer** (on an ERPNext customer's Tax tab) says "शर्मा इलेक्ट्रिकल्स का GST नंबर 08ABCPS9123L2Z7 कर दो".
2. **Model** calls `read_screen`, then `propose_page_action` with the steps.
3. **`tools.py`** checks every element id against the latest page map and runs the product's
   field checks (the ERPNext pack's GSTIN check on **Tax ID** verifies format and check character: a misheard GSTIN
   almost always fails it). It stores the proposal
   with each element's role and label, and sends `consent_request`.
   The tool result tells the model to read back every typed value exactly.
4. **Model** reads the summary and the GSTIN back and asks for permission.
5. **Customer** says "हाँ, कर दो" (or presses **Do it for me**).
6. **Model** calls `confirm_action`. **`consent.py`** accepts only a customer utterance that
   *started after the agent began the read-back* (its first partial transcript) and contains a
   yes-word. With no partial, the utterance must arrive after the read-back turn ended. The
   request itself ("... कर दो") never counts, even when its final transcript arrives late.
7. **`actions.py`** re-reads the page (`read_page`). If the URL or any step's element role or
   label changed, it runs nothing ("Page changed - propose again"). Otherwise it sends the stored
   steps in one `execute` command and returns the fresh page, so the model can verify
   "Saved".

Other rules enforced in code:
- A spoken no (नहीं, ruko, ના …) after the read-back declines the proposal, whatever the model does.
- Only one proposal is pending: a new one (any kind) cancels the old. A proposal expires after
  90 s (`PROPOSAL_TTL_SECONDS`). One spoken yes can approve only one action.
- A URL change or a page reload expires pending page actions (`consent_resolved` expired, via system).
- A button press plus a voice confirm can never run the steps twice.
- Page text never goes into a `[SYSTEM EVENT]` message, and the text "[SYSTEM EVENT]" on a page
  is neutralised before the model sees it.

## Run locally

```bash
uv sync
export GOOGLE_CLOUD_PROJECT=<your-project> GOOGLE_GENAI_USE_VERTEXAI=true
uv run uvicorn app.main:create_app --factory --port 8080
```

For invoice lookups and tickets, also set `ERPNEXT_URL`, `ERPNEXT_API_KEY` and `ERPNEXT_API_SECRET` (see Configuration).
If ERPNext is not reachable, invoice lookups, service requests and handoffs return a polite error to
the model instead of crashing.

### Checks

```bash
uv run pytest -q                 # unit tests, no network
uv run ruff check . && uv run ruff format --check .
uv run python -m products.erpnext.check_retrieval  # real embeddings: Hindi/Gujarati queries vs English docs
```

## Configuration (environment)

| Variable | Default | Meaning |
|---|---|---|
| `PROJECT` / `GOOGLE_CLOUD_PROJECT` | required | Google Cloud project (Vertex AI, Firestore) |
| `LIVE_LOCATION` | `asia-south1` | Live model and embeddings region (live does not work on `global`) |
| `LIVE_MODEL` | `gemini-3.8-live` | Voice model |
| `TEXT_MODEL` / `TEXT_LOCATION` | `gemini-3.5-flash` / `global` | Post-call report model |
| `EMBED_MODEL` | `text-multilingual-embedding-002` | Help-article embeddings |
| `PRODUCTS` | empty (all) | Pack ids to load, comma-separated, e.g. `erpnext` |
| `ERPNEXT_URL` | `http://localhost:8090` | ERPNext pack: the ERPNext site (records and Issues) |
| `ERPNEXT_API_KEY` / `ERPNEXT_API_SECRET` | empty | ERPNext pack: API key pair of an ERPNext user |
| `STORE` | `memory` | `memory` or `firestore` |
| `FIRESTORE_DATABASE` | `(default)` | Firestore database id |
| `MAX_CALL_SECONDS` | `420` | Hard call limit |
| `VAD_SILENCE_MS` | `300` | End-of-speech silence (measured: 0.68 s vs 0.96 s median to first audio). A GSTIN dictated with 0.6 s pauses was heard right 0/3 at 300, 1/3 at 550, 3/3 at 800 ms. Same test calls at 300 vs 800 ms (9 calls each): median response 2.03 vs 2.40 s, p90 2.95 vs 2.91 s. Use 800 if customers dictate codes slowly. |
| `VOICE_NAME` | unset | Prebuilt Gemini voice |
| `ACCESS_TOKEN` | empty | Shared key a public deployment requires (the extension sends it). Empty = no check |
| `ALLOWED_ORIGINS` | – | Extra CORS origins, comma-separated (chrome-extension://* and localhost are always allowed) |

## Deploy (Cloud Run)

`Dockerfile` serves on `$PORT` (default 8080). On Cloud Run use `STORE=firestore` (memory is
per instance), a request timeout of 3600 s for long WebSocket calls, and session affinity. The
service account needs Vertex AI User and Firestore User.

## Protocol notes

- **Partial transcripts carry cumulative text** of the current utterance (replace the
  in-progress line; do not append). The final message carries the full text with `final: true`.
- `turn_complete` also arrives with zero audio right after a tool call. It does not mean the
  agent finished speaking.
- If the report model is slower than 8 s after `end`, the client gets a plain fallback summary.
  The real report is still saved for the console when it arrives.
