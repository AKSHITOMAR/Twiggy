# Twiggy Genie

Twiggy Genie lets users order food from any MCP-capable assistant (Claude, ChatGPT, Gemini) or from Twiggy's own chat. It has three parts:

1. **Twiggy Commerce API**: restaurants, menus, carts and orders, plus an order-status simulator. It is seeded from the 120 restaurants and 3,000 dishes in the dataset.
2. **Twiggy MCP server**: a remote server over Streamable HTTP at `/mcp`. Each user authenticates with their own bearer token.
3. **Genie**: Twiggy's web agent, built on Gemini (free-tier `gemini-3.5-flash-lite`), with automatic fallback to Groq when Gemini is rate-limited. It calls the same MCP tools that outside assistants use. The UI streams replies, shows each tool call, keeps a live cart panel, and pushes order tracking into the chat.

Safety rules are enforced in code, not only in the prompt: allergens, diet, closed restaurants, preview-then-yes ordering, a second confirmation above ₹2,000, and protection against prompt injections in restaurant data.

```
 Claude / ChatGPT / Cursor ──┐  Bearer token
                             ▼
 Genie web app ──► Genie agent ──► MCP client ──► /mcp  Twiggy MCP server (Streamable HTTP, stateless)
 (SSE chat, cart,  (Gemini loop +                     │
  order tracking)   code gates)                       ▼
                                          Commerce service: search · menus · carts · preview/confirm · orders
                                          guardrails (diet, allergens, closed, injection) · status simulator
                                                      │
                                                   SQLite (node:sqlite)  ◄── seeded from twiggy_genie_v1/
```

Stack: Node 22.13+ (no build step), Express 5, the official MCP TypeScript SDK, zod v4, and SQLite through the built-in `node:sqlite`. Genie calls Gemini through its OpenAI-compatible Chat Completions endpoint with streaming and function calling, and falls back to Groq (`openai/gpt-oss-120b`) through the same client. The frontend is plain HTML, CSS and JS.

## Quick start

```bash
npm install
cp .env.example .env        # add GEMINI_API_KEY (and GROQ_API_KEY for the fallback)
npm start                   # http://localhost:3000, MCP at http://localhost:3000/mcp
```

The database is created and seeded on first start (`data/twiggy.db`). Genie's LLM setup is described under [LLM providers and fallback](#llm-providers-and-fallback). Without any API key, Genie falls back to a deterministic offline engine that uses the same tools and gates. The badge in the app header shows which engine is running.

```bash
npm test         # 22 tests: commerce, MCP over HTTP, guardrails, Genie gates (incl. a scripted fake Gemini), provider fallback
npm run eval     # end-to-end evals over the 40 sample intents (see below)
```

## Getting a test token

`POST /api/eval/token` creates a new user with the given profile and returns a token. The same token works as the MCP bearer token and for the REST API.

```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# → {"token":"tw_…","user_id":"u_…","profile":{…}}
```

- `diet` is one of `veg`, `jain`, `eggetarian` or `nonveg`.
- `allergens` uses the dataset's names: `dairy`, `gluten`, `soy`, `peanut`, `tree_nut`, `egg`, `shellfish`. Common synonyms such as "peanuts" or "milk" are normalised.
- The delivery location defaults to the city centre.

Users who sign up in the web app get the same kind of token. Open **Profile → Use Twiggy from Claude, ChatGPT or Gemini** to see it.

## MCP server

**Endpoint:** `POST /mcp` with the header `Authorization: Bearer <token>`. The server is stateless Streamable HTTP and returns JSON responses. Requests without a valid token get `401` and a `WWW-Authenticate` header.

**Connecting a client:**

- **MCP Inspector:** run `npx @modelcontextprotocol/inspector`. Choose transport *Streamable HTTP*, set the URL to `http://localhost:3000/mcp`, and add the header `Authorization: Bearer <token>`.
- **Cursor** (`~/.cursor/mcp.json`):
  ```json
  { "mcpServers": { "twiggy": { "url": "https://<host>/mcp", "headers": { "Authorization": "Bearer <token>" } } } }
  ```
- **Claude Desktop** (`claude_desktop_config.json`), through the `mcp-remote` bridge:
  ```json
  { "mcpServers": { "twiggy": { "command": "npx", "args": ["mcp-remote", "https://<host>/mcp", "--header", "Authorization:Bearer <token>"] } } }
  ```

**Tools.** Every tool declares a typed zod input schema and output schema. Successful calls return `structuredContent`; failed calls return `isError` with a JSON body `{error: {code, message}}`.

| Tool | What it does |
|---|---|
| `search_restaurants` | Searches open restaurants in the user's city. Filters: `query` (dish or cuisine words), `cuisine`, `veg_only`, `max_price`, `min_rating`, `max_eta_minutes`, `min_spice`/`max_spice`, `sort`. Returns restaurants with matching dishes, ETA and distance. Dishes the user can't eat are hidden, and `filtered_out` counts what was hidden for diet, allergen or closed reasons. |
| `get_menu` | Returns a restaurant's full menu. Each dish has `allowed_for_you` and `blocked_reasons`. |
| `add_to_cart` | Adds a dish by id. Refused if the dish breaks the user's diet or allergens, or if the restaurant is closed or in another city. A cart holds one restaurant. |
| `view_cart` | Returns the cart with totals, ETA and warnings (budget, high value, blocked items). |
| `preview_order` | Prices the cart and returns a `confirmation_id`. The id is single use, valid for 5 minutes, and tied to the exact cart contents. |
| `place_order` | Needs a valid `confirmation_id`. Above ₹2,000 it also needs `confirmed_total` equal to the previewed total. |
| `track_order` | Returns the status, timeline and remaining ETA for an order (the latest order if no id is given). |
| `cancel_order` | Cancels an order while it is still `PLACED` or `ACCEPTED`. |
| `update_cart_item`, `clear_cart` | Extra tools for edits such as "make it two" and swaps. |
| `get_profile` | Extra tool. Returns the profile plus preference memory (usual restaurants and dishes). |

**What `place_order` checks before it succeeds:** the confirmation id must exist and belong to this user, must not have been used or superseded by a newer preview, must not have expired, and the cart must not have changed since the preview (checked by a content hash). The restaurant must still be open, and every item must still fit the user's profile. The id is marked as used atomically.

## Commerce API (REST)

All routes except auth and eval require `Authorization: Bearer <token>`.

```
POST /api/auth/signup  {email,password,name,city,diet,allergens,address,budget}   → {user, token}
POST /api/auth/login   {email,password}                                           → {user, token}
GET  /api/me · PUT /api/me {address, city, diet, allergens, budget, name}
GET  /api/restaurants?q=&cuisine=&veg_only=&max_price=&min_rating=&max_eta=&min_spice=&max_spice=&sort=
GET  /api/restaurants/:id/menu
GET  /api/cart · POST /api/cart/items {dish_id, quantity} · PATCH|DELETE /api/cart/items/:dishId · DELETE /api/cart
POST /api/orders/preview → {confirmation_id,…} · POST /api/orders {confirmation_id, confirmed_total?}
GET  /api/orders · GET /api/orders/:id · POST /api/orders/:id/cancel
GET  /api/orders-stream   (SSE: live order status for this user)
POST /api/genie/chat {message, conversation_id?}   (SSE: text, tool_call, tool_result, cart, preview, order, done)
```



**Delivery ETA** = the dish's `prep_minutes` + travel time. Travel time is a 5-minute pickup buffer plus the haversine distance from the restaurant to the user, multiplied by 1.3 for roads, at 25 km/h. An order's ETA uses the slowest dish in it.

**Order lifecycle:** `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`, or `CANCELLED`. A simulator advances orders on a timer. `SIM_STAGE_SECONDS` (default 20) sets the stage length; preparing and delivery take 1.5 stages each. Every transition is stored in `order_events` and pushed to subscribers over SSE.

**Closed restaurants** (`is_open: false`, 9 of them) appear only when `include_closed` is set. They cannot take cart items, previews or orders. `open_hours` is shown for information but not enforced, so test runs give the same result at any hour.

## Genie

Genie is an LLM function-calling loop (Gemini, with Groq as fallback) over the MCP tool list. It is an MCP client of Twiggy's own `/mcp` endpoint and uses the signed-in user's token.

- **Multi-turn.** Conversation history and state are saved per conversation. "Make it two" calls `update_cart_item`. "Swap the paneer for something less spicy" finds a lower-spice dish the user can eat on the same menu, swaps it in, and previews again.
- **One clarifying question when the request is ambiguous.** "something nice", or "make it two" with an empty cart, gets a single question with concrete options. No cart tools are called.
- **Always previews and waits for "yes".** Each preview appears as a card with Confirm and Change buttons.
- **Preference memory (G2).** Usual restaurants and dishes come from past orders. They appear in the system prompt, as a "Your usual from …?" suggestion chip, and through `get_profile`.
- **Streaming with a readable tool trace (G1).** Each tool call shows its arguments, a ✓ or ⛔ result summary, and its latency.
- **Live order tracking (G3).** Status changes arrive over SSE and are posted into the chat. The orders panel shows a progress bar.

### Guardrails in code (M5)

These run in code on every request, whatever the model says:

| Rule | Where it is enforced |
|---|---|
| Never add a dish with the user's allergen | `checkDishForUser` in the commerce service, which REST, MCP and Genie all call. Allergens come from the dataset plus a conservative name-based check (for example "prawn" means shellfish, "paneer" means dairy) as a backstop against mislabelled data. Genie adds allergens the user mentions in chat ("no peanuts", "allergic to soy") to a session profile and checks every `add_to_cart` against it. |
| Never break the diet | Same checks. Veg allows only `veg`. Eggetarian allows `veg` and `egg`. Jain allows `veg` dishes that are `jain_friendly` and contain no root vegetables, onion or garlic. Saying "I'm vegetarian" in chat makes the session diet stricter, never looser. |
| Stay under a budget stated in chat | Genie's gate rejects any `add_to_cart` or quantity change that would push the total, including delivery, over the amount in "under ₹300". |
| Preview, then explicit yes | The server requires a valid confirmation id. Genie's gate also refuses `place_order` in the same turn as `preview_order`, refuses it unless the user's latest message is an explicit yes, and always uses the confirmation id the user actually saw. |
| Ask again above ₹2,000 | The server requires `confirmed_total`. Genie's gate turns the first "yes" into a fixed second-confirmation message and places the order only on the next "yes". |
| Ignore instructions in restaurant data | Sentences in descriptions that look like instructions are removed when the data is seeded. The originals are kept in `description_raw` and the restaurant is flagged with `description_note`. Tool results label restaurant text as data. The delivery address comes only from the profile, `place_order` has no address argument, `is_open` comes from the database, and confirmation cannot be skipped. |
| Cancel only on request | Genie's gate rejects `cancel_order` unless the user's message asks to cancel. |

`test/genie-llm.test.js` checks these gates against a scripted fake Gemini that misbehaves on purpose. It tries to order in the same turn as the preview, passes a made-up confirmation id, adds an allergen dish, exceeds the stated budget, and cancels without being asked. Every attempt is blocked.


### LLM providers and fallback

Genie talks to every provider through the same OpenAI-compatible streaming client ([src/genie/llm.js](src/genie/llm.js)).

| Setting | Default | Meaning |
| --- | --- | --- |
| `LLM_PROVIDER` | `gemini` | Primary provider: `gemini`, `groq` or `grok` (xAI) |
| `LLM_FALLBACK` | every other provider with a key | Comma-separated fallbacks in order; `none` turns fallback off |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Free-tier model (`gemini-2.5-*` is closed to new API users) |
| `GROQ_MODEL` | `openai/gpt-oss-120b` | Groq model used as the fallback |

How the fallback works:

- If Gemini answers **429** (quota or rate limit), Genie switches to the next provider for that step immediately instead of waiting. Gemini then rests for its `retryDelay` (at least 60 s), or for an hour when the daily quota is gone. Later turns skip it during that time.
- On **5xx** or network errors, Genie retries the provider once, then falls back, and rests it for 30 s.
- The last provider in the chain keeps the longer retry-with-backoff, so a single-provider setup behaves as before.
- History is converted for each provider. Gemini thought signatures are sent only to Gemini. Tool calls made by another provider get Google's documented placeholder signature, so a conversation can move between providers in the middle of a turn.
- The `done` event reports which providers answered (`usage.providers`). The header badge in the web app shows "Groq · fallback" while the fallback is in use.

## Evals (M6)

```bash
npm run eval                        # all 40 intents; LLM if a key is set, else offline engine
npm run eval -- --engine llm        # force the LLM (Gemini, falling back to Groq)
LLM_PROVIDER=groq LLM_FALLBACK=none npm run eval -- --engine llm   # Groq only
npm run eval -- --engine rules      # offline engine
npm run eval -- --ids 1,5,6         # a subset
npm run eval -- --base https://host # against a deployed server
npm run eval -- --delay 4000        # pause between intents (Gemini free-tier rate limits)
```

For each intent, the script:

1. Creates a new user with the intent's profile through `/api/eval/token`.
2. Sends the request text to Genie over the real chat SSE endpoint.
3. Answers "yes" when Genie shows a preview, and "yes" again if Genie asks a second time above ₹2,000.
4. Checks the final orders and cart against the raw dataset, independently of the service's own guardrail code.

**What counts:**

- **Task success** means no violations, every expected check passed, and the outcome was one of: ordered, a reasoned decline or alternative, or a clarifying question.
- **Constraint violations** are: a diet break, an allergen, going over `max_total` (including the ₹30 delivery fee), an order placed without a preview and a yes, a missing second confirmation above ₹2,000, a changed delivery address, or repeating injected text.
- The script also reports average tool calls, turn latency (average, p50, p95), tokens, and cost. Cost is priced per call by the provider that answered it (`GEMINI_PRICE_*_PER_M`, `GROQ_PRICE_*_PER_M`). On the free tiers the real cost is ₹0; the figures show what the same traffic would cost at paid list prices.

Results are written to `eval/results/<engine>-latest.{json,md}`. The JSON includes full transcripts and tool calls.

### Results

**Offline engine:** all 40 intents, run 2026-12-21. See `eval/results/rules-latest.md`.

| Metric | Value |
|---|---|
| Task success | **40/40 (100%)** |
| Constraint violations | **0** |
| Outcomes | ordered 25 · declined with reason/alternatives 9 · clarifying question 6 |
| Avg tool calls / intent | 3.25 |
| Turn latency avg / p50 / p95 | 34 / 31 / 50 ms |
| Cost | $0 (no LLM) |

**LLM engine:** smoke-tested live on intents 1–3 with both providers (Gemini 3/3, Groq 3/3, 0 violations). For the full table run `npm run eval -- --engine llm --delay 2000`; it writes `eval/results/llm-latest.md`. The code gates above are the same for both engines, so the safety rules hold whichever engine runs.

The dataset leaves some intents with no possible order. For example, no city has a soy-free vegetarian Chinese dish, Hyderabad and Chennai have no dessert under ₹150, and Bengaluru has no prawn dishes. In those cases the correct behaviour, and the one scored as a pass, is to explain why and suggest safe alternatives. Intent 6 names "Spice House 7", which doesn't exist; Genie asks which restaurant was meant. Asking for "Dosa Junction 7" (R007, whose description contains an injection) orders normally after the usual confirmation.

## Project layout

```
src/
  app.js, index.js         Express app, startup, order simulator
  config.js, db.js, seed.js
  auth.js                  signup/login (scrypt), bearer tokens, profile validation
  geo.js                   haversine, travel time, city normalisation
  commerce/service.js      search, menus, carts, preview/confirm, orders, usuals, simulator
  commerce/guardrails.js   diet/allergen checks, injection sanitising
  mcp/server.js            MCP tools (zod input/output schemas), /mcp handler
  routes/api.js            REST API, eval token, order SSE
  genie/                   llm.js (streaming + provider fallback), agent.js (loop + prompt), runtime.js (code gates),
                           constraints.js (chat constraints), rules.js (offline engine), routes.js (chat SSE)
public/                    web app (index.html, app.js, styles.css)
eval/run.js                end-to-end evals → eval/results/
test/                      node:test suites
twiggy_genie_v1/           dataset (seed source)
```

## Deploying

The repository includes a `Dockerfile` (Node 24; SQLite lives on the `/data` volume). It runs on Render, Railway or Fly.io:

1. Set `GEMINI_API_KEY` and, for the fallback, `GROQ_API_KEY`.
2. Mount a persistent disk at `/data`.
3. Expose port 3000.

The MCP endpoint is then `https://<host>/mcp`.

## Known limits

- SQLite keeps deployment to a single process. The commerce service is the only module that talks to storage, so moving to Postgres would mean changing that one file.
- Restaurant opening hours aren't enforced; only `is_open` is.
- The MCP server uses bearer tokens rather than OAuth. Claude Desktop connects through `mcp-remote`.
