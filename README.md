# Twiggy Genie

Twiggy Genie is an AI-powered food ordering platform that enables users to discover restaurants, explore menus, manage carts, and place orders through AI assistants such as Claude, ChatGPT, Gemini, and Cursor using the Model Context Protocol (MCP) — or directly through its web application.
<p>
  <a href="https://twiggy-3rgh.vercel.app/"><strong>🚀 Try Live Application</strong></a> 
</p>

**Architecture and technical decisions:** [ARCHITECTURE.md](ARCHITECTURE.md)
## Application Screenshots

### 1. Login & Signup
![Twiggy Login](docs/screenshots/login.png)

### 2. Home Page
![Twiggy Home](docs/screenshots/home.png)

### 3. Restaurant Menu
![Restaurant Menu](docs/screenshots/restaurant-menu.png)

### 4. Shopping Cart
![Twiggy Cart](docs/screenshots/cart.png)

### 5. Genie AI Assistant
![Genie AI Chat](docs/screenshots/genie-chat.png)

### 6. User Profile
![User Profile](docs/screenshots/profile.png)

---

## ✨ What is Twiggy Genie?

Twiggy Genie is an AI-powered food ordering platform built around three core components:

1. **Twiggy Commerce API** – Manages restaurants, menus, carts, orders, and order-status simulation. It is seeded with **120 restaurants and 3,000 dishes**.

2. **Twiggy MCP Server** – Exposes commerce functionality through a stateless **Streamable HTTP MCP endpoint (`/mcp`)**. Each user authenticates using their own bearer token.

3. **Genie AI Agent** – Twiggy's built-in AI assistant, powered by **Gemini with automatic Groq fallback**. It uses the same MCP tools available to external AI assistants.

The web application brings everything together with:
- Streaming AI conversations.
- Real-time tool-call traces.
- A live shopping cart.
- Order tracking directly within the chat.

### 🛡️ Safety by Design

Safety rules are enforced through application-level logic, not just AI prompts:

- **Allergen & dietary checks** – Validates orders against dietary restrictions and allergen information.
- **Restaurant availability** – Prevents orders from closed restaurants.
- **Order confirmation** – Shows an order preview and requires explicit user confirmation before placing an order.
- **High-value order protection** – Requires an additional confirmation for orders above **₹2,000**.
- **Prompt-injection protection** – Guards against malicious instructions embedded in restaurant data.

## Architecture

The platform supports two ways to interact with the commerce system: the web application and external MCP-compatible AI assistants.

```text
                  USERS
                    |
          +---------+---------+
          |                   |
          v                   v
     WEB APPLICATION     EXTERNAL AI CLIENTS
          |              Claude / ChatGPT /
          |              Gemini / Cursor
          v                   |
       REST API                | Bearer Token
          |                   v
          v              MCP SERVER
      GENIE AGENT              |
          |                   |
          v                   |
       MCP CLIENT              |
          |                   |
          +---------+---------+
                    |
                    v
             COMMERCE SERVICE
                    |
          +---------+----------+
          |         |          |
          v         v          v
       Search     Cart       Orders
          |         |          |
          +---------+----------+
                    |
                    v
                  SQLite
```

Genie acts as an MCP client, while external assistants connect directly to the MCP server. Both use the same commerce tools and business rules.



## 🛠️ Tech Stack

| Layer | Technologies |
|---|---|
| Backend | Node.js 22.13+, Express 5 |
| AI / LLM | Gemini, Groq |
| AI Integration | OpenAI-compatible Chat Completions API |
| AI Tool Calling | Official MCP SDK |
| MCP Transport | Streamable HTTP |
| Validation | Zod v4 |
| Database | SQLite (`node:sqlite`) |
| Frontend | HTML, CSS, JavaScript |
| Testing | Node.js test runner |
| Deployment | Vercel, Docker-compatible hosting |

---

## 📌 Feature Status

| Feature | Status |
|---|---|
| M1 — Authentication and user profiles | ✅ Complete |
| M2 — Restaurant discovery and commerce API | ✅ Complete |
| M3 — MCP server with authenticated tools | ✅ Complete |
| M4 — Genie AI agent and multi-turn conversations | ✅ Complete |
| M5 — Code-enforced safety guardrails | ✅ Complete |
| M6 — Automated evaluation suite | ✅ Complete |
| G1 — Streaming responses and tool-call traces | ✅ Complete |
| G2 — Preference memory | ✅ Complete |
| G3 — Live order tracking through SSE | ✅ Complete |
| Hinglish support | 🟡 Partial |
| Voice ordering and group orders | ❌ Not implemented |

---

## 🔑 Demo Accounts

Three demo accounts are created automatically on startup. Set `DEMO_USERS=0` to disable them.

**Password for all demo accounts:** `twiggy123`

| Email | Diet | Allergies | City | Budget |
|---|---|---|---|---|
| `asha@demo.twiggy.in` | Vegetarian | Peanut | Bengaluru | ₹500 |
| `rohan@demo.twiggy.in` | Non-veg | Shellfish | Mumbai | ₹800 |
| `meera@demo.twiggy.in` | Jain | None | Delhi | ₹400 |

Demo accounts are shared, so their carts and orders may be visible to other users. For an independent session, create your own account.

---

## 🚀 Getting Started

### Prerequisites

- Node.js 22.13 or later
- npm
- Gemini API key (optional)
- Groq API key (optional)

### Installation

```bash
git clone https://github.com/AKSHITOMAR/Twiggy.git

cd Twiggy

npm install

cp .env.example .env

npm start
```

The application runs at:

```text
http://localhost:3000
```

MCP endpoint:

```text
http://localhost:3000/mcp
```

The database is created and seeded automatically on first startup.

Without API keys, Genie uses a deterministic offline engine with the same tools and safety gates.

### Run tests

```bash
npm test
npm run eval
```

The test suite covers commerce, MCP over HTTP, guardrails, Genie confirmation gates, and provider fallback.

---

## 🔐 Environment Variables

Configure these variables in your `.env` file:

| Variable | Default | Description |
|---|---|---|
| `GEMINI_API_KEY` | None | Primary Gemini API key |
| `GROQ_API_KEY` | None | Groq fallback API key |
| `LLM_PROVIDER` | `gemini` | Primary LLM provider |
| `LLM_FALLBACK` | Other available providers | Fallback provider order |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Gemini model |
| `GROQ_MODEL` | `openai/gpt-oss-120b` | Groq model |
| `GENIE_MODE` | `auto` | AI execution mode |
| `PORT` | `3000` | Application port |
| `DB_PATH` | `./data/twiggy.db` | SQLite database location |
| `SIM_STAGE_SECONDS` | `20` | Order simulation stage duration |
| `DEMO_USERS` | Enabled | Set to `0` to disable demo users |

API keys:
- [Get Gemini API Key](https://aistudio.google.com/apikey)
- [Get Groq API Key](https://console.groq.com/keys)

---

## 🌐 Web Application

The web application provides a complete food-ordering experience.

### Explore
- Search restaurants and dishes.
- Filter by cuisine, rating, delivery time, price, and dietary preferences.
- View restaurant ratings, ETA, and distance.
- Discover dishes suitable for the user's profile.

### Restaurant and Menu
- Browse restaurant menus.
- View ingredients, spice levels, and bestseller tags.
- Add dishes and manage quantities.
- Identify dishes that do not match dietary restrictions.

### Cart and Checkout
- Review cart items and bill details.
- View delivery address and estimated arrival time.
- Preview an order before placing it.
- Require additional confirmation for orders above ₹2,000.

### Orders
- Track the order lifecycle.
- Receive live status updates through Server-Sent Events.
- Cancel eligible orders.
- Reorder previous purchases.

### Ask Genie
- Chat with the AI assistant.
- See streaming responses and tool execution traces.
- Modify cart items through natural language.
- Preview orders and confirm them.
- Receive order updates directly in chat.

---

## 🤖 MCP Server

**Endpoint:** `POST /mcp`

Authentication:

```http
Authorization: Bearer <token>
```

The MCP server uses stateless Streamable HTTP and exposes typed tools through the official MCP SDK.

### Available Tools

| Tool | Description |
|---|---|
| `search_restaurants` | Search restaurants using cuisine, price, rating, and dietary filters. |
| `get_menu` | Retrieve a restaurant's menu and dish suitability. |
| `add_to_cart` | Add a dish to the user's cart. |
| `view_cart` | View cart items, totals, and warnings. |
| `preview_order` | Generate an order preview and confirmation ID. |
| `place_order` | Place an order after validating confirmation. |
| `track_order` | Track an order's status and ETA. |
| `cancel_order` | Cancel an eligible order. |
| `update_cart_item` | Update item quantities. |
| `clear_cart` | Clear the cart. |
| `get_profile` | Retrieve user profile and preference memory. |

### Connecting an MCP Client

Run the MCP Inspector:

```bash
npx @modelcontextprotocol/inspector
```

Choose **Streamable HTTP**, enter:

```text
https://twiggy-3rgh.vercel.app/mcp
```

Add the authentication header:

```text
Authorization: Bearer <your-token>
```

You can obtain your token from the application's Profile section.

---

## 🧠 Genie AI Agent

Genie is an LLM-powered agent that uses MCP tools to perform food-ordering operations.

### Key Capabilities

- **Multi-turn conversations:** Understands follow-up requests such as "make it two" and "swap this for something less spicy".
- **Clarification:** Asks a question when a request is ambiguous.
- **Order confirmation:** Always previews an order and waits for explicit confirmation.
- **Preference memory:** Uses previous orders to identify frequently ordered restaurants and dishes.
- **Streaming tool traces:** Displays tool calls, results, and execution latency.
- **Live tracking:** Sends order-status updates into the conversation.

### LLM Providers

Genie uses Gemini as its primary provider and Groq as a fallback.

| Provider | Model |
|---|---|
| Gemini | `gemini-3.5-flash-lite` |
| Groq | `openai/gpt-oss-120b` |

The fallback mechanism handles rate limits, server errors, and network failures.

---

## 🛡️ Guardrails and Safety

Safety checks run in code across REST, MCP, and Genie operations.

| Rule | Implementation |
|---|---|
| Allergen protection | Blocks dishes containing user allergens. |
| Dietary restrictions | Enforces vegetarian, Jain, and other dietary preferences. |
| Budget protection | Prevents cart changes that exceed a stated budget. |
| Order confirmation | Requires a valid, single-use confirmation ID. |
| High-value orders | Requires a second confirmation above ₹2,000. |
| Prompt injection protection | Treats restaurant descriptions as untrusted data. |
| Cancellation protection | Cancels orders only when explicitly requested. |

The order confirmation ID is tied to the user's cart contents and expires after five minutes.

---

## 📊 Evaluation Results

Twiggy includes an end-to-end evaluation suite with 40 sample intents.

Run:

```bash
npm run eval
```

To force the LLM engine:

```bash
npm run eval -- --engine llm
```

To run the offline engine:

```bash
npm run eval -- --engine rules
```

### Offline Evaluation Results

**Last recorded run:** December 26, 2026

| Metric | Result |
|---|---|
| Task success | **40/40 (100%)** |
| Constraint violations | **0** |
| Successful orders | 25 |
| Reasoned declines / alternatives | 9 |
| Clarifying questions | 6 |
| Average tool calls per intent | 3.25 |
| Average latency | 55 ms |
| Cost | $0 |

### LLM Smoke Tests

- Gemini: 3/3 successful, zero violations.
- Groq: 3/3 successful, zero violations.

The full 40-intent LLM evaluation can be run using the evaluation command above.

---

## 📁 Project Structure

```text
Twiggy/
│
├── docs/
│   └── screenshots/
│       ├── home.png
│       ├── login.png
│       ├── restaurant-menu.png
│       ├── cart.png
│       ├── genie-chat.png
│       └── profile.png
│
├── src/
│   ├── app.js
│   ├── index.js
│   ├── config.js
│   ├── db.js
│   ├── auth.js
│   ├── geo.js
│   │
│   ├── commerce/
│   │   ├── service.js
│   │   └── guardrails.js
│   │
│   ├── mcp/
│   │   └── server.js
│   │
│   ├── routes/
│   │   └── api.js
│   │
│   └── genie/
│       ├── llm.js
│       ├── agent.js
│       ├── runtime.js
│       ├── constraints.js
│       └── rules.js
│
├── public/
│   ├── index.html
│   ├── app.js
│   └── styles.css
│
├── eval/
│   ├── run.js
│   └── results/
│
├── test/
├── twiggy_genie_v1/
├── ARCHITECTURE.md
├── Dockerfile
├── README.md
└── package.json
```

---

## ☁️ Deployment

**Live deployment:** [Twiggy Genie on Vercel](https://twiggy-3rgh.vercel.app/)

The current application is deployed through GitHub integration with Vercel.

### Important deployment considerations

The current Vercel deployment uses SQLite at `/tmp/twiggy.db`. Vercel's temporary filesystem is not durable or shared across serverless instances. Consequently, users, tokens, carts, and orders should not be treated as persistent across instances or redeployments.

For a more reliable production deployment, use a shared persistent database such as PostgreSQL and a hosting environment that supports the application's long-running processes, SSE connections, and order simulator.

The repository also includes a Dockerfile for container-based deployment. A host with persistent storage can be used when retaining SQLite.

---

## 🤝 AI Usage

AI tools were used during development as pair-programming assistants.

| Area | AI Contribution | Developer Contribution |
|---|---|---|
| Architecture | Assisted with initial design | Defined requirements and reviewed architecture |
| Backend | Assisted with API and service implementation | Reviewed, tested, and refined functionality |
| MCP | Assisted with tool schemas and server implementation | Integrated and tested MCP workflows |
| Genie | Assisted with the LLM agent and code gates | Selected providers and designed fallback behaviour |
| Frontend | Assisted with UI development and redesign | Defined UI direction and reviewed the experience |
| Testing | Assisted with test and evaluation scripts | Ran tests and resolved failures |
| Documentation | Assisted with README and architecture documentation | Reviewed and edited documentation |

---

## ⚠️ Known Limitations

- SQLite is not suitable for multi-instance serverless persistence.
- Restaurant opening hours are not enforced; the `is_open` field controls availability.
- MCP authentication currently uses bearer tokens rather than OAuth.
- Claude Desktop connects through the `mcp-remote` bridge.
- The dataset does not include food images, so dishes currently use cuisine-based emoji illustrations.
- Voice ordering and group ordering are not implemented yet.

---

**Built to explore the intersection of AI agents, MCP, backend engineering, and real-world commerce workflows.**
