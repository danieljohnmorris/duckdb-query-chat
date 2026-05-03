import * as duckdb from '@duckdb/duckdb-wasm';

let db = null;
let conn = null;

export async function initDuckDB() {
  const bundles = duckdb.getJsDelivrBundles();
  const bundle = await duckdb.selectBundle(bundles);
  const worker = await duckdb.createWorker(bundle.mainWorker);
  const logger = new duckdb.ConsoleLogger();
  db = new duckdb.AsyncDuckDB(logger, worker);
  await db.instantiate(bundle.mainModule, bundle.pthreadWorker);
  conn = await db.connect();
}

// Load the bundled Starlink TSV into a `starlink` table.
// Columns are taken from McDowell's GCAT — we keep the most useful subset
// and rename them to friendlier names so the LLM can reason about them.
export async function loadStarlinkData() {
  const url = new URL('/starlink.tsv', window.location.href).toString();
  const res = await fetch(url);
  const text = await res.text();
  await db.registerFileText('starlink.tsv', text);

  // Column 0 is "#JCAT" — we strip the leading # so DuckDB doesn't treat the
  // header line as a comment. Easiest path: rewrite once and re-register.
  const cleaned = text.replace(/^#JCAT/, 'JCAT');
  await db.registerFileText('starlink_clean.tsv', cleaned);

  await conn.query(`
    CREATE OR REPLACE TABLE raw AS
    SELECT * FROM read_csv('starlink_clean.tsv',
      delim = '\\t',
      header = true,
      ignore_errors = true,
      all_varchar = true);
  `);

  // Project a friendly view with parsed dates and numeric columns.
  // McDowell's date format is "YYYY Mon DD" (e.g. "2018 Feb 22"); some have
  // trailing time/uncertainty markers we strip first.
  await conn.query(`
    CREATE OR REPLACE TABLE starlink AS
    SELECT
      JCAT                                                      AS jcat,
      Satcat                                                    AS satcat,
      Name                                                      AS name,
      PLName                                                    AS payload_name,
      Launch_Tag                                                AS launch_tag,
      Owner                                                     AS owner,
      State                                                     AS state,
      Manufacturer                                              AS manufacturer,
      Bus                                                       AS bus,
      Status                                                    AS status,  -- R=reentered, O=on-orbit, etc.
      try_strptime(trim(LDate), '%Y %b %e')                     AS launch_date,
      try_strptime(trim(regexp_replace(DDate, '\\?', '')), '%Y %b %e')
                                                                AS decay_date,
      try_cast(trim(Mass) AS DOUBLE)                            AS mass_kg,
      try_cast(trim(Perigee) AS DOUBLE)                         AS perigee_km,
      try_cast(trim(Apogee) AS DOUBLE)                          AS apogee_km,
      try_cast(trim(Inc) AS DOUBLE)                             AS inclination_deg,
      OpOrbit                                                   AS operational_orbit
    FROM raw
    WHERE upper(Name) LIKE 'STARLINK%' OR upper(PLName) LIKE 'STARLINK%';
  `);
}

export async function getSchema() {
  const result = await conn.query(`DESCRIBE starlink`);
  return result.toArray().map((r) => ({
    column: r.column_name,
    type: r.column_type
  }));
}

export async function runSQL(sql) {
  const result = await conn.query(sql);
  const rows = result.toArray().map((r) => r.toJSON());
  const columns = result.schema.fields.map((f) => f.name);
  return { columns, rows };
}

export async function rowCount() {
  const r = await conn.query(`SELECT COUNT(*) AS n FROM starlink`);
  return Number(r.toArray()[0].n);
}
