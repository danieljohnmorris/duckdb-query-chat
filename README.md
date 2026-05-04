# DuckDB Query Chat

Ask plain-English questions about two datasets, served as one chat box. Claude turns each question into SQL, [DuckDB-WASM](https://duckdb.org/docs/api/wasm/overview) runs it in your browser. No backend.

Two tables, two access patterns:

- `starlink` (local): Jonathan McDowell's [General Catalog of Artificial Space Objects](https://planet4589.org/space/gcat/), filtered to ~12,000 Starlink rows. Bundled in the repo.
- `speedtest` (remote): [Ookla Open Data](https://registry.opendata.aws/speedtest-global-performance/) Q4 2024 fixed-broadband tiles, ~3 million rows. Streamed directly from S3 parquet via HTTP range requests, no download step.

## How it works

1. On page load, DuckDB-WASM boots in a Web Worker.
2. `public/starlink.tsv` (3.5 MB, bundled) is loaded into a `starlink` table with parsed dates and numeric columns.
3. A `speedtest` view is registered against the Ookla S3 parquet URL. Nothing downloads until a query touches it; then DuckDB-WASM uses HTTP range requests to fetch just the needed column chunks (the file is 360 MB, but a typical aggregate query reads single-digit MB).
4. You type a question. The page POSTs it to `api.anthropic.com` with both schemas plus a few-shot system prompt (cached after the first call) and asks Claude Sonnet 4.6 to emit a single DuckDB query against whichever table fits.
5. The returned SQL is executed in-browser via DuckDB-WASM. Results render as a table.

The Anthropic API key lives in `localStorage` and is sent only to `api.anthropic.com`. The Starlink data never leaves the browser; the Ookla data is fetched from a public S3 bucket directly into the browser, never touching any server you control.

## Run locally

```sh
npm install
npm run dev
```

Open http://localhost:5173 and paste an Anthropic API key (get one from [console.anthropic.com](https://console.anthropic.com)).

## Build & deploy

```sh
npm run build
```

Outputs a static site to `dist/`. Drop it on any static host — Cloudflare Pages, GitHub Pages, S3, an nginx container. No server-side runtime needed.

## Things to ask

Starlink (local table, instant):
- _how many Starlinks are still in orbit?_
- _decay rate by year since 2020_
- _average operational lifetime in days_
- _top 10 launches by satellite count_
- _which orbital shells have the most active satellites?_

Speedtest (S3 parquet, first hit ~5 s, subsequent queries fast):
- _median fixed-broadband download speed in Q4 2024_
- _average latency weighted by tests_
- _top 10 tiles by download speed with at least 100 tests_

Ookla open data has no ISP column, so you can't filter to Starlink users. It's geographic broadband performance, included here to show the same chat box working against a remote parquet without any download step.

## Files

| File | Role |
|---|---|
| `index.html` | Single page with API key input and chat UI |
| `src/main.js` | Boot, chat loop, table rendering |
| `src/duckdb.js` | DuckDB-WASM init, Starlink table setup, Ookla speedtest view |
| `src/llm.js` | Anthropic API call (NL to SQL) with both schemas in the system prompt |
| `public/starlink.tsv` | Bundled catalog snapshot, ~3.5 MB |

## Caveats

- McDowell's catalog updates daily; the bundled snapshot is frozen at build time. Re-fetch from `https://planet4589.org/space/gcat/tsv/cat/satcat.tsv` and re-filter to refresh.
- Claude occasionally writes SQL that doesn't compile against DuckDB's exact dialect. The error is surfaced verbatim — usually obvious in the message, ignore-and-rephrase usually works.
- Cost per question is roughly &lt;$0.01 with Sonnet (system prompt is cached after the first call).
- Rendered as `String()` after `toJSON()`; large numbers (BigInt) come out fine but very long strings will look ugly. Acceptable for a demo.

## Why this is useful (not just a toy)

It's the same pattern as the production setup: a static site that loads parquet/CSV into DuckDB-WASM and queries it locally, plus an LLM that handles the natural-language layer. Swap the dataset and re-deploy and you have an internal data explorer that costs nothing to run, doesn't need a database server, and where the data never leaves the user's browser.

## License

MIT — see [LICENSE](LICENSE).
