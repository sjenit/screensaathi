# Product packs

A product pack teaches ScreenSaathi about one customer product. The core agent (`app/`) is the
same for every product; everything product-specific lives here, one folder per product.

## Who does what

| Actor | Responsibility |
|---|---|
| **Core** (`app/`) | Voice call, reading the screen, highlighting, consent, running approved steps, filing tickets, post-call report. Never names a product. |
| **Pack** (`products/<id>/`) | Says what the product is, how to talk about it, where its help docs are, which records the agent may look up, which values to check, and where tickets go. |
| **Loader** (`app/product.py`) | At startup imports every `products/<id>/` (folders starting with `_` are skipped) and calls its `load()`. `PRODUCTS=a,b` limits it to some ids. |
| **Call handler** | Picks the pack whose `id` or `name` matches the extension's product name. An unknown name ends the call with an error listing the products it serves. |

## What a pack holds

| Part | Field | Used by | ERPNext example |
|---|---|---|---|
| Name | `id`, `name` | Loader, extension ("Product name" setting must match) | `erpnext`, `ERPNext` |
| What it is | `prompt.description` | Agent prompt, post-call report | "an open-source business app (ERP) that Indian small businesses use for GST invoices, …" |
| How to speak | `prompt.speech_rules`, `prompt.spoken_codes` | Agent prompt, read-back | Indian number format; read GSTINs slowly |
| Success text | `prompt.success_message` | Agent prompt (verify after acting) | `"Saved" (or "Submitted" for invoices)` |
| Staff-only intake | `prompt.staff_only_example`, `prompt.intake_fields` | Agent prompt | registered GST state change: new state, address, reason… |
| Record rules | `prompt.records` | Agent prompt (RECORDS section) | when to call `lookup_invoices` |
| Help docs | `docs_dir` (+ `warm_query`) | `search_docs` | `docs/*.md`, 11 articles |
| Extra tools | `tools(session)` | Offered to the model next to the core tools | `lookup_invoices` |
| Value checks | `field_checks` | Before consent, on typed values and ticket details | GSTIN format + check character |
| Request types | `request_categories` | `propose_service_request` enum (`other` is always added, for handoffs) | `gst_registration_change`, … |
| Ticket backend | `tickets` | Files approved requests and handoffs | ERPNext `POST /api/resource/Issue` |
| Report tags | `report_topics` | Post-call topic examples | "gstin update" |

## Add a new product

1. **Make the folder:** `products/<id>/__init__.py` with a `load()` that returns a
   `ProductPack` (copy `erpnext/__init__.py` as a start).
2. **Write help docs:** one markdown file per task in `products/<id>/docs/`. Use `# Title`,
   `## Section` headings. To let the agent point at the right button, add
   `<!-- highlight: <button label>; page: <left-menu link> -->`.
3. **Connect the ticket backend:** an object with
   `async create_support_request(*, category, subject, details, priority, call_id)` that returns
   `{"id": ..., "status": ...}` and raises a subclass of `app.product.ProductError` on failure.
4. **Add record lookups (optional):** a class with `self.session` and async methods wrapped in
   `@activity("Looking up your …")` from `app.toolkit`. The method name, parameters and
   docstring are what the model sees. Return `{"error": ...}` instead of raising.
5. **Add value checks (optional):** a `FieldCheck` for each code customers dictate (tax IDs,
   order numbers). A misheard value is then refused before the customer is asked to approve.
6. **Write tests** in `products/<id>/tests/` (see `erpnext/tests/`). Reuse `tests.harness.Harness`
   to drive the core tools with your pack.
7. **Set the extension:** in the side panel settings, set "Product name" to your pack's name and
   "Works on these sites" to the product's URL.

## Rules

- **Packs import from the core; the core never imports a pack.** `tests/test_products.py` fails
  if a product name appears in `app/`.
- **Pack text is plain text.** It is inserted into the prompt as-is (no template syntax).
- **Config comes from the pack's own environment variables**, read in `load()`.
