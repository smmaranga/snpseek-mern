/**
 * bench_scalability.js
 * --------------------
 * Benchmarks Manticore Search at increasing dataset sizes:
 * 3,000 → 10,000 → 50,000 → 100,000 records
 *
 * Uses a COMPLETELY SEPARATE index "variety_scale_test" and does NOT
 * touch your production "variety_index_3k" at any point.
 *
 * Synthetic records mirror the real schema and use WEIGHTED distributions
 * derived from the actual 3K dataset at runtime — so skew matches real data.
 *
 * Run: node scripts/bench_scalability.js
 * Output: scalability_results.json
 */

import axios from "axios";
import fs from "fs";
import mongoose from "mongoose"; // FIX 1: was missing

const MANTICORE_SQL = "http://localhost:9308/sql?mode=raw";
const SCALE_INDEX   = "variety_scale_test";
const BATCH_SIZE    = 500;
const QUERY_RUNS    = 10;
const QUERY_WARMUP  = 3;

const SCALE_SIZES   = [3_000, 10_000, 50_000, 100_000];

const VARIETY_PREFIXES = [
  "ir", "irat", "iri", "irri", "bg", "br", "cr", "dr", "hr", "mr",
  "sin", "mal", "pin", "gen", "aro", "aus", "ind", "trop", "temp",
  "peta", "geng", "swarna", "samba", "basmati", "jasmine", "azucena"
];

const VARIETY_SUFFIXES = [
  "1", "2", "3", "4", "5", "64", "72", "36", "8", "9",
  "a", "b", "c", "early", "late", "dwarf", "tall", "red", "white"
];

const DESCRIPTORS = [
  "variety", "rice", "cultivar", "accession", "landrace",
  "improved", "traditional", "local", "upland", "lowland",
  "irrigated", "rainfed", "aromatic", "glutinous", "non-glutinous"
];

// ---------------------------------------------------------------------------
// Load NDJSON
// ---------------------------------------------------------------------------
function loadNDJSON(path) {
  return fs.readFileSync(path, "utf-8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));
}

// ---------------------------------------------------------------------------
// Weighted random picker
// ---------------------------------------------------------------------------
function weightedRandom(items, weights) {
  const total = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (let i = 0; i < items.length; i++) {
    r -= weights[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

// ---------------------------------------------------------------------------
// Bell-curve-like numeric generator
// ---------------------------------------------------------------------------
function gaussLike(min, max) {
  const r = (Math.random() + Math.random() + Math.random()) / 3;
  return +(min + r * (max - min)).toFixed(2);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function esc(s) {
  return String(s ?? "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

function nv(v) {
  return v != null && !isNaN(v) ? v : 0;
}

function avg(arr) {
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function percentile(arr, p) {
  const sorted = [...arr].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];
}

async function sqlPost(sql) {
  return axios.post(MANTICORE_SQL, sql, {
    headers: { "Content-Type": "text/plain" },
  });
}

// ---------------------------------------------------------------------------
// Variety name generator
// ---------------------------------------------------------------------------
function randomVarietyName() {
  const prefix = VARIETY_PREFIXES[Math.floor(Math.random() * VARIETY_PREFIXES.length)];
  const suffix = VARIETY_SUFFIXES[Math.floor(Math.random() * VARIETY_SUFFIXES.length)];
  const connector = Math.random() > 0.5 ? "-" : " ";
  return `${prefix}${connector}${suffix}`;
}

// FIX 2: removed duplicate — only one makeKeywords definition kept (the correct 3-arg version)
function makeKeywords(irisId, country, subpop) {
  const varName    = randomVarietyName();
  const varName2   = randomVarietyName();
  const descriptor = DESCRIPTORS[Math.floor(Math.random() * DESCRIPTORS.length)];
  const irgcNum    = `irgc ${Math.floor(Math.random() * 90000) + 10000}-${Math.floor(Math.random() * 5) + 1}`;
  return `${varName}::${irgcNum} ${varName} ${varName2} ${irisId} ${country.toLowerCase()} ${subpop} ${descriptor} rice`;
}

// ---------------------------------------------------------------------------
// Profile real data to extract weighted distributions
// ---------------------------------------------------------------------------
function profileRealData(records) {
  const count = (field) => {
    const tally = {};
    for (const r of records) {
      const val = r[field] ?? "__null__";
      tally[val] = (tally[val] || 0) + 1;
    }
    const sorted = Object.entries(tally).sort((a, b) => b[1] - a[1]);
    return {
      items:   sorted.map(([k]) => k === "__null__" ? null : k),
      weights: sorted.map(([, v]) => v),
    };
  };

  const numericStats = (field) => {
    const vals = records.map((r) => r[field]).filter((v) => v != null && !isNaN(v));
    if (!vals.length) return { min: 0, max: 1 };
    return { min: Math.min(...vals), max: Math.max(...vals) };
  };

  console.log("  Profiling real data distributions...");

  const profile = {
    subpopulation: count("subpopulation"),
    country:       count("country"),
    awpr_repro:    count("awpr_repro"),
    endo:          count("endo"),
    spkf_v2:       count("spkf_v2"),
    lsen_v2:       count("lsen_v2"),
    pth_v2:        count("pth_v2"),
    ligsh_v2:      count("ligsh_v2"),
    numeric: {
      grwt100:    numericStats("grwt100"),
      cult_repro: numericStats("cult_repro"),
      cudi_repro: numericStats("cudi_repro"),
      cuno_repro: numericStats("cuno_repro"),
      grlt:       numericStats("grlt"),
      grwd:       numericStats("grwd"),
      hdg_80head: numericStats("hdg_80head"),
      liglt:      numericStats("liglt"),
      llt:        numericStats("llt"),
      lwd:        numericStats("lwd"),
      plt_post:   numericStats("plt_post"),
      sdht:       numericStats("sdht"),
    },
  };

  console.log(`    subpopulations : ${profile.subpopulation.items.length} unique values`);
  console.log(`    countries      : ${profile.country.items.length} unique values`);
  console.log(`    top subpop     : "${profile.subpopulation.items[0]}" (${profile.subpopulation.weights[0]} records)`);
  console.log(`    top country    : "${profile.country.items[0]}" (${profile.country.weights[0]} records)`);
  console.log(`    grwt100 range  : ${profile.numeric.grwt100.min} – ${profile.numeric.grwt100.max}`);
  console.log(`    plt_post range : ${profile.numeric.plt_post.min} – ${profile.numeric.plt_post.max}`);
  console.log(`    hdg_80head     : ${profile.numeric.hdg_80head.min} – ${profile.numeric.hdg_80head.max}\n`);

  return profile;
}

// ---------------------------------------------------------------------------
// Synthetic record generator
// ---------------------------------------------------------------------------
function makeSyntheticRecord(i, profile) {
  const subpop  = weightedRandom(profile.subpopulation.items, profile.subpopulation.weights);
  const country = weightedRandom(profile.country.items,       profile.country.weights);
  const name    = `SYN-VAR-${String(i).padStart(7, "0")}`;
  const irisId  = `IRIS 313-${300000 + i}`;
  const n       = profile.numeric;

  return {
    iris_id:             irisId,
    name,
    accession:           `IRGC-SYN${i}`,
    accession_name:      `${randomVarietyName()}::irgc ${Math.floor(Math.random() * 90000) + 10000}-${Math.floor(Math.random() * 5) + 1}`,
    country,
    subpopulation:       subpop,
    source:              "synthetic",
    keywords:            makeKeywords(irisId, country, subpop),
    facet_country:       country,
    facet_subpopulation: subpop,
    scent:               null,
    awpr_repro:          weightedRandom(profile.awpr_repro.items, profile.awpr_repro.weights),
    endo:                weightedRandom(profile.endo.items,       profile.endo.weights),
    spkf_v2:             weightedRandom(profile.spkf_v2.items,   profile.spkf_v2.weights),
    lsen_v2:             weightedRandom(profile.lsen_v2.items,    profile.lsen_v2.weights),
    pth_v2:              weightedRandom(profile.pth_v2.items,     profile.pth_v2.weights),
    noco_rev:            null,
    ligsh_v2:            weightedRandom(profile.ligsh_v2.items,   profile.ligsh_v2.weights),
    grwt100:             gaussLike(n.grwt100.min,    n.grwt100.max),
    cult_repro:          gaussLike(n.cult_repro.min, n.cult_repro.max),
    cudi_repro:          gaussLike(n.cudi_repro.min, n.cudi_repro.max),
    cuno_repro:          gaussLike(n.cuno_repro.min, n.cuno_repro.max),
    fllt:                null,
    flwd:                null,
    grlt:                gaussLike(n.grlt.min,       n.grlt.max),
    grwd:                gaussLike(n.grwd.min,       n.grwd.max),
    hdg_80head:          gaussLike(n.hdg_80head.min, n.hdg_80head.max),
    liglt:               gaussLike(n.liglt.min,      n.liglt.max),
    llt:                 gaussLike(n.llt.min,         n.llt.max),
    lwd:                 gaussLike(n.lwd.min,         n.lwd.max),
    plt_post:            gaussLike(n.plt_post.min,   n.plt_post.max),
    pno:                 null,
    sdht:                gaussLike(n.sdht.min,        n.sdht.max),
  };
}

// ---------------------------------------------------------------------------
// Bulk insert into SCALE_INDEX
// ---------------------------------------------------------------------------
async function bulkInsert(records) {
  for (let i = 0; i < records.length; i += BATCH_SIZE) {
    const batch = records.slice(i, i + BATCH_SIZE);
    const vals = batch.map((r) => (
      `('${esc(r.iris_id)}','${esc(r.name)}','${esc(r.accession)}',` +
      `'${esc(r.accession_name)}','${esc(r.country)}','${esc(r.subpopulation)}',` +
      `'${esc(r.source)}','${esc(r.keywords)}','${esc(r.facet_country)}',` +
      `'${esc(r.facet_subpopulation)}','${esc(r.scent)}','${esc(r.awpr_repro)}',` +
      `'${esc(r.endo)}','${esc(r.spkf_v2)}','${esc(r.lsen_v2)}',` +
      `'${esc(r.pth_v2)}','${esc(r.noco_rev)}','${esc(r.ligsh_v2)}',` +
      `${nv(r.grwt100)},${nv(r.cult_repro)},${nv(r.cudi_repro)},${nv(r.cuno_repro)},` +
      `${nv(r.fllt)},${nv(r.flwd)},${nv(r.grlt)},${nv(r.grwd)},` +
      `${nv(r.hdg_80head)},${nv(r.liglt)},${nv(r.llt)},${nv(r.lwd)},` +
      `${nv(r.plt_post)},${nv(r.pno)},${nv(r.sdht)})`
    )).join(",");

    await sqlPost(
      `INSERT INTO ${SCALE_INDEX} (` +
      `iris_id,name,accession,accession_name,country,subpopulation,source,keywords,` +
      `facet_country,facet_subpopulation,scent,awpr_repro,endo,spkf_v2,lsen_v2,` +
      `pth_v2,noco_rev,ligsh_v2,` +
      `grwt100,cult_repro,cudi_repro,cuno_repro,fllt,flwd,grlt,grwd,` +
      `hdg_80head,liglt,llt,lwd,plt_post,pno,sdht` +
      `) VALUES ${vals}`
    );
  }
}

// ---------------------------------------------------------------------------
// Show a small sample of records to confirm data looks correct
// ---------------------------------------------------------------------------
async function showSample() {
  const res = await sqlPost(`SELECT iris_id, name, facet_country, facet_subpopulation, grwt100, plt_post FROM ${SCALE_INDEX} LIMIT 3`);
  const body = res.data;
  const resultSet = Array.isArray(body) ? body[0] : body;
  const rows = resultSet?.data ?? [];
  if (rows.length === 0) {
    console.log("  Sample: (no rows returned)");
    return;
  }
  console.log("  Sample records:");
  for (const row of rows) {
    console.log(`    iris_id=${row.iris_id}  country=${row.facet_country}  subpop=${row.facet_subpopulation}  grwt100=${row.grwt100}  plt_post=${row.plt_post}`);
  }
}

// ---------------------------------------------------------------------------
// Verify record count after insert
// ---------------------------------------------------------------------------
async function verifyCount(expectedSize) {
  const res = await sqlPost(`SELECT COUNT(*) FROM ${SCALE_INDEX}`);
  const body = res.data;
  const resultSet = Array.isArray(body) ? body[0] : body;
  const row = resultSet?.data?.[0] ?? {};
  const actual =
    row["count(*)"] ??
    row["COUNT(*)"] ??
    Object.values(row)[0] ??
    "?";

  const match = Number(actual) === Number(expectedSize);
  const icon = match ? "[OK]" : "[!!]";
  console.log(`  Count check: ${actual} / ${expectedSize} ${icon}`);

  if (actual === "?") {
    console.log(`  [debug] raw response: ${JSON.stringify(body).slice(0, 300)}`);
  }

  return match;
}

// ---------------------------------------------------------------------------
// Query benchmark
// ---------------------------------------------------------------------------
const QUANT_FIELDS = [
  "grwt100","cult_repro","cudi_repro","cuno_repro","fllt","flwd",
  "grlt","grwd","hdg_80head","liglt","llt","lwd","plt_post","pno","sdht",
];
const CAT_FIELDS = [
  "scent","awpr_repro","endo","spkf_v2","lsen_v2","pth_v2","noco_rev","ligsh_v2",
];

function buildSQL(params) {
  const where = [];
  let matchClause = "";

  if (params.q) {
    const sanitized = params.q.replace(/::/g, " ").trim();
    matchClause = `MATCH('@keywords ${esc(sanitized)}*')`;
  }
  if (params.subpopulation) where.push(`facet_subpopulation='${esc(params.subpopulation)}'`);
  if (params.country)       where.push(`facet_country='${esc(params.country)}'`);

  for (const f of QUANT_FIELDS) {
    if (params[`${f}_min`] != null) where.push(`${f}>=${parseFloat(params[`${f}_min`])}`);
    if (params[`${f}_max`] != null) where.push(`${f}<=${parseFloat(params[`${f}_max`])}`);
  }
  for (const f of CAT_FIELDS) {
    if (params[f]) where.push(`${f}='${esc(params[f])}'`);
  }

  const all = [matchClause, ...where].filter(Boolean).join(" AND ");
  return `SELECT id FROM ${SCALE_INDEX}${all ? ` WHERE ${all}` : ""} LIMIT 5000 OPTION max_matches=5000`;
}

async function benchQuery(params) {
  const sql = buildSQL(params);

  for (let i = 0; i < QUERY_WARMUP; i++) {
    try { await sqlPost(sql); } catch (_) {}
  }

  const times = [];
  for (let i = 0; i < QUERY_RUNS; i++) {
    const start = performance.now();
    await sqlPost(sql);
    times.push(performance.now() - start);
  }

  return {
    avg_ms: +avg(times).toFixed(2),
    p95_ms: +percentile(times, 95).toFixed(2),
    min_ms: +Math.min(...times).toFixed(2),
    max_ms: +Math.max(...times).toFixed(2),
  };
}

// ---------------------------------------------------------------------------
// Benchmark queries
// ---------------------------------------------------------------------------
const BENCH_QUERIES = [
  { id: "BQ1", type: "prefix",      label: "Prefix 'ir'",          params: { q: "ir" } },
  { id: "BQ2", type: "keyword",     label: "Keyword 'philippines'", params: { q: "philippines" } },
  { id: "BQ3", type: "filter",      label: "Subpop: indx",          params: { subpopulation: "indx" } },
  { id: "BQ4", type: "combined",    label: "Prefix 'ir' + PH",      params: { q: "ir", country: "Philippines" } },
  { id: "BQ5", type: "range",       label: "grwt100 3–5",           params: { grwt100_min: 3, grwt100_max: 5 } },
  { id: "BQ6", type: "range",       label: "hdg_80head 80–90",      params: { hdg_80head_min: 80, hdg_80head_max: 90 } },
  { id: "BQ7", type: "categorical", label: "pth_v2=5",              params: { pth_v2: "5" } },
  { id: "BQ8", type: "multi",       label: "PH + awpr_repro=1",     params: { country: "Philippines", awpr_repro: "1" } },
];

// FIX 3: MongoDB bench queries defined at module level (used inside main)
const MONGO_BENCH_QUERIES = [
  { id: "BQ1", label: "Prefix 'ir'",          regex: "ir" },
  { id: "BQ2", label: "Keyword 'philippines'", regex: "philippines" },
];

// ---------------------------------------------------------------------------
// Create the scale test index
// ---------------------------------------------------------------------------
async function createScaleIndex() {
  await sqlPost(
    `CREATE TABLE ${SCALE_INDEX} (
      iris_id             string,
      name                text,
      accession           string,
      accession_name      text,
      country             text,
      subpopulation       text,
      source              string,
      keywords            text,
      facet_country       string attribute,
      facet_subpopulation string attribute,
      scent               string attribute,
      awpr_repro          string attribute,
      endo                string attribute,
      spkf_v2             string attribute,
      lsen_v2             string attribute,
      pth_v2              string attribute,
      noco_rev            string attribute,
      ligsh_v2            string attribute,
      grwt100             float,
      cult_repro          float,
      cudi_repro          float,
      cuno_repro          float,
      fllt                float,
      flwd                float,
      grlt                float,
      grwd                float,
      hdg_80head          float,
      liglt               float,
      llt                 float,
      lwd                 float,
      plt_post            float,
      pno                 float,
      sdht                float
    ) min_prefix_len='1' engine='columnar'`
  );
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main() {
  // ── 0. Connect to MongoDB ─────────────────────────────────────────────────
  // FIX 4: moved mongoose connection inside main() so top-level await is avoided
  const mongoConn = await mongoose.createConnection(
    "mongodb://localhost:27017/snpmern-scale"
  ).asPromise();

  const mongoCol = mongoConn.db.collection("varieties_scale");

  // ── 1. Setup Manticore index ───────────────────────────────────────────────
  console.log(`Setting up ${SCALE_INDEX}...`);
  try {
    await sqlPost(`DROP TABLE IF EXISTS ${SCALE_INDEX}`);
    await createScaleIndex();
    console.log(`${SCALE_INDEX} created successfully.\n`);
  } catch (err) {
    console.error("Failed to create scale index:", err.response?.data || err.message);
    await mongoConn.close();
    process.exit(1);
  }

  // ── 2. Load real data & profile distributions ─────────────────────────────
  const realData = loadNDJSON("./accessions.json");
  console.log(`Real records loaded: ${realData.length}`);

  const profile = profileRealData(realData);

  // ── 3. Build synthetic pool ────────────────────────────────────────────────
  const maxSize = Math.max(...SCALE_SIZES);
  const syntheticPool = [];
  for (let i = 0; i < maxSize - realData.length; i++) {
    syntheticPool.push(makeSyntheticRecord(i, profile));
  }
  const fullPool = [...realData, ...syntheticPool];
  console.log(`Full pool: ${fullPool.length} records (${realData.length} real + ${syntheticPool.length} synthetic)\n`);

  const scaleResults = [];

  // ── 4. Run benchmarks at each scale size ──────────────────────────────────
  for (const targetSize of SCALE_SIZES) {
    console.log("=".repeat(50));
    console.log(`Scale: ${targetSize.toLocaleString()} records`);
    console.log("=".repeat(50));

    const slice = fullPool.slice(0, targetSize);

    // — Manticore —
    process.stdout.write(`  Dropping and recreating ${SCALE_INDEX}... `);
    await sqlPost(`DROP TABLE IF EXISTS ${SCALE_INDEX}`);
    await createScaleIndex();
    console.log(`done.`);

    process.stdout.write(`  Indexing ${targetSize.toLocaleString()} records (Manticore)... `);
    const indexStart = performance.now();
    await bulkInsert(slice);
    const indexTime = +(performance.now() - indexStart).toFixed(0);
    console.log(`${indexTime} ms`);

    await verifyCount(targetSize);
    await showSample();

    // — MongoDB — FIX 5: bulk insert and query loop moved inside the scale loop
    await mongoCol.deleteMany({});
    process.stdout.write(`  Indexing ${targetSize.toLocaleString()} records (MongoDB)... `);
    const mongoIndexStart = performance.now();
    for (let j = 0; j < slice.length; j += BATCH_SIZE) {
      await mongoCol.insertMany(slice.slice(j, j + BATCH_SIZE), { ordered: false });
    }
    const mongoIndexTime = +(performance.now() - mongoIndexStart).toFixed(0);
    console.log(`${mongoIndexTime} ms`);

    for (const bq of MONGO_BENCH_QUERIES) {
      process.stdout.write(`  [Mongo] ${bq.label}... `);
      const times = [];
      for (let r = 0; r < QUERY_RUNS; r++) {
        const start = performance.now();
        await mongoCol.find({
          keywords: { $regex: bq.regex, $options: "i" }
        }).limit(5000).toArray();
        times.push(performance.now() - start);
      }
      const avgT = avg(times);
      console.log(`avg=${avgT.toFixed(2)}ms`);
    }

    // — Manticore query benchmarks —
    const scaleRow = {
      size: targetSize,
      real_records:      Math.min(realData.length, targetSize),
      synthetic_records: Math.max(0, targetSize - realData.length),
      indexing_ms:       indexTime,
      indexing_mongo_ms: mongoIndexTime,
      queries: {},
    };

    for (const bq of BENCH_QUERIES) {
      process.stdout.write(`  ${bq.id} ${bq.label}... `);
      const stats = await benchQuery(bq.params);
      scaleRow.queries[bq.id] = { label: bq.label, type: bq.type, ...stats };
      console.log(`avg=${stats.avg_ms}ms p95=${stats.p95_ms}ms`);
    }

    scaleResults.push(scaleRow);
  }

  // ── 5. Summary table ──────────────────────────────────────────────────────
  console.log("\n\n=== SCALABILITY SUMMARY ===\n");
  const pad = (s, n) => String(s ?? "").padEnd(n);
  const header = [
    pad("Scale", 10), pad("IndexTime", 12),
    ...BENCH_QUERIES.map((q) => pad(q.id, 14)),
  ].join(" ");
  console.log(header);
  console.log("-".repeat(header.length));

  for (const r of scaleResults) {
    const queryCols = BENCH_QUERIES.map((bq) => {
      const s = r.queries[bq.id];
      return pad(s ? `${s.avg_ms}/${s.p95_ms}` : "—", 14);
    });
    console.log(
      pad(r.size.toLocaleString(), 10),
      pad(`${r.indexing_ms}ms`, 12),
      ...queryCols
    );
  }
  console.log("(query columns: avg/p95 ms)");

  // ── 6. Cleanup ────────────────────────────────────────────────────────────
  console.log(`\nTruncating ${SCALE_INDEX}...`);
  await sqlPost(`TRUNCATE TABLE ${SCALE_INDEX}`);
  console.log(`Done. ${SCALE_INDEX} is empty.`);
  console.log(`To drop it entirely: mysql -h 127.0.0.1 -P 9306 -e "DROP TABLE ${SCALE_INDEX}"`);

  await mongoConn.close();

  // ── 7. Save results ────────────────────────────────────────────────────────
  const output = {
    meta: {
      run_at:            new Date().toISOString(),
      real_record_count: realData.length,
      synthetic_method:  "weighted-random from real data profile + gaussLike numerics",
      top_subpopulation: profile.subpopulation.items[0],
      top_country:       profile.country.items[0],
    },
    results: scaleResults,
  };

  fs.writeFileSync("scalability_results.json", JSON.stringify(output, null, 2));
  console.log("Saved → scalability_results.json");
}

main().catch(console.error);