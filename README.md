# NSE MCP Dashboard

A FastAPI service that calls the [NSE Bhavcopy MCP server](https://mcp.nseindia.in/bhavcopy/cm/mcp)
and a React dashboard built on top of it.

The backend talks to the MCP server directly over the Streamable HTTP transport (JSON-RPC),
so no LLM or API key is needed.

## What you get

- **Market** – benchmarks, India VIX, breadth, top gainers/losers, most active stocks, index movers, for any trading date
- **Stock** – quote, price chart (1M–1Y), moving averages, returns, 52-week range, volatility, volume, comparison with an index, corporate actions
- **Indices** – all NSE indices, with history chart, returns and valuation (P/E, P/B, dividend yield)
- **Compare** – up to 10 stocks or indices side by side, flagging splits/bonuses that distort returns
- **Tool explorer** – run any MCP tool with a form generated from its schema

## Run

Backend (Python 3.10+):

```bash
cd backend
python -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/uvicorn app.main:app --port 8000
```

Frontend (Node 20+), with hot reload on http://localhost:5173:

```bash
cd frontend
npm install
npm run dev
```

Or build the UI once and let FastAPI serve everything on http://localhost:8000:

```bash
cd frontend && npm install && npm run build
```

### Docker

One image builds the UI and serves it together with the API on http://localhost:8000:

```bash
docker compose up --build
```

To use another host port, run it in the background on port 9000 instead:

```bash
PORT=9000 docker compose up --build -d
```

Without Compose: `docker build -t nse-mcp-dashboard . && docker run -p 8000:8000 nse-mcp-dashboard`.
The `NSE_*` settings below can be passed as environment variables.

### Port already in use

If port 8000 is taken, stop whatever is listening on it (macOS and Linux):

```bash
lsof -ti tcp:8000 | xargs kill -9
```

If it is the Docker container, stop it with:

```bash
docker compose down
```

## API

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/health` | Checks the connection to the MCP server |
| GET | `/api/tools` | Lists the available MCP tools and their input schemas |
| GET | `/api/tools/{name}` | One tool's description and input schema |
| POST | `/api/tools/{name}` | Calls a tool; the JSON body is the tool's arguments |

```bash
curl -X POST localhost:8000/api/tools/get_stock_history \
  -H 'Content-Type: application/json' \
  -d '{"symbol": "TCS", "months": 3, "endDate": "today"}'
```

Arguments are validated against the tool's schema before the call (422 on mismatch).
Upstream failures return 502, timeouts 504. Interactive docs are at `/docs`.

## Configuration

Environment variables (or `backend/.env`):

| Variable | Default | Purpose |
| --- | --- | --- |
| `NSE_MCP_URL` | `https://mcp.nseindia.in/bhavcopy/cm/mcp` | MCP endpoint |
| `NSE_MCP_TIMEOUT_SECONDS` | `30` | Upstream request timeout |
| `NSE_TOOLS_CACHE_SECONDS` | `600` | How long the tool list is cached |
| `NSE_ALLOW_MUTATING_TOOLS` | `false` | Expose tools not marked read-only (e.g. `force_gc`) |

## Tests

```bash
cd backend && .venv/bin/pip install -r requirements-dev.txt && .venv/bin/pytest -q
cd frontend && npm run lint && npm run build
```

Data is end-of-day and for educational and research purposes only; it is not investment advice.
