import * as duckdb from '@duckdb/duckdb-wasm';

let db = null;
let conn = null;

// Q4 2024 fixed broadband Ookla parquet. Hosted on S3 with CORS open.
// DuckDB-WASM uses HTTP range requests to fetch only the column chunks
// each query needs, so the 360 MB file isn't downloaded in full.
const OOKLA_URL =
  'https://ookla-open-data.s3.amazonaws.com/parquet/performance/type=fixed/year=2024/quarter=4/2024-10-01_performance_fixed_tiles.parquet';

export async function initDuckDB() {
  const bundles = duckdb.getJsDelivrBundles();
  const bundle = await duckdb.selectBundle(bundles);
  const worker = await duckdb.createWorker(bundle.mainWorker);
  const logger = new duckdb.ConsoleLogger();
  db = new duckdb.AsyncDuckDB(logger, worker);
  await db.instantiate(bundle.mainModule, bundle.pthreadWorker);
  conn = await db.connect();
}

// Local-bundled Starlink table from McDowell GCAT.
export async function loadStarlinkData() {
  const url = new URL('/starlink.tsv', window.location.href).toString();
  const res = await fetch(url);
  const text = await res.text();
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
      Status                                                    AS status,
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
  await conn.query('DROP TABLE raw;');
}

// Remote Ookla speedtest table - nothing is downloaded until a query runs.
export async function setupSpeedtestView() {
  await conn.query(
    `CREATE OR REPLACE VIEW speedtest AS SELECT * FROM read_parquet('${OOKLA_URL}');`
  );
}

export async function getSchemas() {
  const star = await conn.query('DESCRIBE starlink');
  const spd = await conn.query('DESCRIBE speedtest');
  return {
    starlink: star.toArray().map((r) => ({ column: r.column_name, type: r.column_type })),
    speedtest: spd.toArray().map((r) => ({ column: r.column_name, type: r.column_type }))
  };
}

export async function runSQL(sql) {
  const result = await conn.query(sql);
  const rows = result.toArray().map((r) => r.toJSON());
  const columns = result.schema.fields.map((f) => f.name);
  return { columns, rows };
}

export async function rowCount() {
  const r = await conn.query('SELECT COUNT(*) AS n FROM starlink');
  return Number(r.toArray()[0].n);
}
