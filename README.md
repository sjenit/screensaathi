# ScreenSaathi

A voice agent that sees the customer's screen and helps inside any web product, in Hindi, Gujarati,
Hinglish or English. It points at the right button (Guide), does the steps after the customer says yes
(Act), and files a complete service request or hands off to a human (Hand off).

The first supported product is **ERPNext**, the open-source ERP that many Indian small businesses use
for GST billing. ScreenSaathi needs no change to ERPNext's code: it reads ERPNext's normal pages and
uses ERPNext's normal REST API.

## Parts and who does what

| Part | Path | Job |
|---|---|---|
| Chrome extension | [apps/extension](apps/extension) | Side panel call UI. Streams mic audio, plays the agent's voice, reads the page (page map + screenshot on change), highlights elements, runs approved steps, measures latency. WXT + React + TS. |
| Agent service | [services/agent](services/agent) | Runs the call on Gemini Live through Google ADK. Owns the tools, the consent gate, help-doc search (Vertex AI multilingual embeddings), call records (memory or Firestore), and the post-call summary + friction report. FastAPI. |
| ERPNext product pack | [services/agent/products/erpnext](services/agent/products/erpnext) | Everything the agent knows about ERPNext: prompt rules, help articles, invoice lookups and tickets (ERPNext **Issues**) through its REST API, and the GSTIN check on **Tax ID**. The core agent has no product-specific code; how to add a product: [products/README.md](services/agent/products/README.md). |
| Contract | [contracts/protocol.md](contracts/protocol.md) | The WebSocket messages, page map shape, consent rules and latency definitions shared by the extension and the agent. |

## Run it locally

Prerequisites: Node 22 + pnpm, Python 3.12 + uv, a Google Cloud project with Vertex AI enabled, and
gcloud application default credentials (`gcloud auth application-default login`). For the ERPNext
pack you also need an ERPNext site and an API key pair for a user on it.

```bash
# 1. Agent (port 8080)
cd services/agent && uv sync
export GOOGLE_CLOUD_PROJECT=<your-project> GOOGLE_GENAI_USE_VERTEXAI=true
export ERPNEXT_URL=http://localhost:8090 ERPNEXT_API_KEY=<key> ERPNEXT_API_SECRET=<secret>
uv run uvicorn app.main:create_app --factory --port 8080

# 2. Extension
cd apps/extension && pnpm install && pnpm build
#    chrome://extensions -> Developer mode -> Load unpacked -> apps/extension/.output/chrome-mv3
```

Open your ERPNext site, click the ScreenSaathi toolbar icon, then **Call ERPNext support**. The
extension only reads and acts on the sites in its settings ("Works on these sites", default
`http://localhost:8090`; gear icon to change).

After each call the side panel shows a summary in the customer's language. **Open console** shows
latency (median / p90), resolution share, languages per call, consent audit and friction reports.

## Tests

| Part | Command |
|---|---|
| Agent (core + ERPNext pack) | `cd services/agent && uv run pytest -q` (real Firestore check: `RUN_FIRESTORE_TESTS=1`) |
| Extension | `cd apps/extension && pnpm test` |
| Help-doc search, real embeddings | `cd services/agent && uv run python -m products.erpnext.check_retrieval` |

## Deploy

The agent ships with a `Dockerfile` for Cloud Run. Set `ACCESS_TOKEN` on a public deployment and paste
the same value into the extension settings (gear icon) with the agent URL. The deployed agent needs an
ERPNext site it can reach. Details: [services/agent/README.md](services/agent/README.md).
