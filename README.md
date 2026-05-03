# DuckDB Query Chat

Ask plain-English questions about every Starlink satellite ever launched. Claude turns each question into SQL, [DuckDB-WASM](https://duckdb.org/docs/api/wasm/overview) runs it against the data — all in your browser. No backend.

The dataset is Jonathan McDowell's [General Catalog of Artificial Space Objects](https://planet4589.org/space/gcat/), filtered to ~12,000 Starlink rows.

## How it works

1. On page load, DuckDB-WASM boots in a Web Worker.
2. The bundled `public/starlink.tsv` is loaded into a `starlink` table with parsed dates and numeric columns.
3. You type a question. The page POSTs it to `api.anthropic.com` with the table schema + a few-shot system prompt (cached after the first call) and asks Claude Sonnet 4.6 to emit a single DuckDB query.
4. The returned SQL is executed in-browser via DuckDB-WASM. Results render as a table.

The Anthropic API key lives in `localStorage` and is sent only to `api.anthropic.com`. The dataset never leaves the browser.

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

- _how many Starlinks are still in orbit?_
- _decay rate by year since 2020_
- _average operational lifetime in days_
- _top 10 launches by satellite count_
- _which orbital shells have the most active satellites?_

## Files

| File | Role |
|---|---|
| `index.html` | Single page with API key input and chat UI |
| `src/main.js` | Boot, chat loop, table rendering |
| `src/duckdb.js` | DuckDB-WASM init + Starlink table setup |
| `src/llm.js` | Anthropic API call (NL → SQL) |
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
