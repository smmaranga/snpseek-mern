// /**
//  * bench_latency.js
//  * ----------------
//  * Measures client-side query latency across Manticore Search, MongoDB Native
//  * (regex), and Atlas Search. Uses the actual 3K Rice Genomes dataset.
//  *
//  * Run:    node bench_latency.js
//  * Output: latency_results.json
//  *
//  * Design notes:
//  *   - RUNS=30, WARMUP=5: warmup discards cold-start I/O and JIT effects.
//  *   - All three engines receive semantically equivalent queries where possible.
//  *   - Range and categorical filters are Manticore-only (MongoDB/Atlas lack
//  *     structured phenotype filter endpoints in this framework).
//  *   - For combined queries (Q11, Q12), Manticore uses the `designation` param
//  *     (MATCH scoped to @name/@accession_name) to match correctness bench
//  *     behaviour. MongoDB and Atlas receive only the text component (no facet
//  *     filter) since their endpoints do not support combined text+facet queries;
//  *     their result counts will therefore differ and are noted accordingly.
//  *   - Latency is measured client-side (Node.js performance.now()) and includes
//  *     HTTP round-trip overhead to localhost. Server-internal timing reported
//  *     by Manticore (elapsed_ms) is not used here so all three engines are
//  *     measured on the same basis.
//  */

// import axios from "axios";
// import fs from "fs";

// const VARIETY_SERVICE = "http://localhost:5004";
// const ATLAS_URL       = `${VARIETY_SERVICE}/varieties/atlas-search`;
// const MANTICORE_URL   = `${VARIETY_SERVICE}/varieties/search`;
// const MONGO_URL       = `${VARIETY_SERVICE}/varieties/mongo-search`;

// const RUNS   = 30;
// const WARMUP = 5;

// // ---------------------------------------------------------------------------
// // Test cases
// //
// // Prefix queries use `q` for all three engines so they are measured on equal
// // footing (all route to a broad keyword/text scan). The `designation` param
// // is used only for combined queries (Q11, Q12) where field-scoped matching is
// // required to produce a meaningful intersection with facet filters.
// //
// // Result counts (n=) reflect actual retrieval, not design intent, because
// // each engine's query surface is different. See notes per query.
// // ---------------------------------------------------------------------------
// const TEST_CASES = [
//   // ── Prefix / Autocomplete ──────────────────────────────────────────────────
//   // All three engines use q= (broad keyword scan) for fair latency comparison.
//   // Manticore routes to @keywords with prefix expansion; MongoDB uses $regex;
//   // Atlas uses autocomplete pipeline. Result counts vary per engine.
//   {
//     id: "Q01", type: "prefix",
//     label: "Prefix 'ir' — keywords (all engines)",
//     note: "All engines use broad keyword/text scan. Manticore n≈2509 because IRIS IDs, IRGC codes, and IRRI-affiliated tokens all start with 'ir' in the keywords field. For field-scoped prefix matching see correctness bench Q10.",
//     manticore: { q: "ir" },
//     mongo:     { q: "ir" },
//     atlas:     { q: "ir" },
//     atlasOk: true,
//   },
//   {
//     id: "Q02", type: "prefix",
//     label: "Prefix 'sin' — keywords (6 expected)",
//     note: "Unambiguous prefix — 'sin' tokens appear only in accession_names starting with 'sin'.",
//     manticore: { q: "sin" },
//     mongo:     { q: "sin" },
//     atlas:     { q: "sin" },
//     atlasOk: true,
//   },
//   {
//     id: "Q03", type: "prefix",
//     label: "Prefix 'mal' — keywords (~10 expected)",
//     manticore: { q: "mal" },
//     mongo:     { q: "mal" },
//     atlas:     { q: "mal" },
//     atlasOk: true,
//   },
//   {
//     id: "Q04", type: "prefix",
//     label: "Prefix 'pin' — keywords (~8 expected)",
//     manticore: { q: "pin" },
//     mongo:     { q: "pin" },
//     atlas:     { q: "pin" },
//     atlasOk: true,
//   },
//   {
//     id: "Q05", type: "prefix",
//     label: "Prefix 'gen' — keywords (~11 expected)",
//     note: "Manticore n≈11 because 'gen' prefix matches tokens in both accession_name and keywords fields (e.g. 'genebank', 'genetics'). See correctness bench Q04 for full explanation.",
//     manticore: { q: "gen" },
//     mongo:     { q: "gen" },
//     atlas:     { q: "gen" },
//     atlasOk: true,
//   },

//   // ── Keyword ────────────────────────────────────────────────────────────────
//   {
//     id: "Q06", type: "keyword",
//     label: "Keyword 'philippines' (229 expected)",
//     manticore: { q: "philippines" },
//     mongo:     { q: "philippines" },
//     atlas:     { q: "philippines" },
//     atlasOk: true,
//   },
//   {
//     id: "Q07", type: "keyword",
//     label: "Keyword 'ind3' — subpop token",
//     manticore: { q: "ind3" },
//     mongo:     { q: "ind3" },
//     atlas:     { q: "ind3" },
//     atlasOk: true,
//   },
//   {
//     id: "Q08", type: "keyword",
//     label: "Keyword 'indx' (614 expected)",
//     manticore: { q: "indx" },
//     mongo:     { q: "indx" },
//     atlas:     { q: "indx" },
//     atlasOk: true,
//   },

//   // ── Attribute filter ───────────────────────────────────────────────────────
//   // Manticore uses exact facet WHERE clauses (facet_country, facet_subpopulation).
//   // MongoDB and Atlas receive the value as a text query (regex / autocomplete).
//   {
//     id: "Q09", type: "filter",
//     label: "Country filter: Philippines (229 records)",
//     note: "Manticore: exact facet_country='Philippines'. MongoDB/Atlas: text query — result counts match because 'Philippines' is an unambiguous token.",
//     manticore: { country: "Philippines" },
//     mongo:     { q: "Philippines" },
//     atlas:     { q: "Philippines" },
//     atlasOk: true,
//   },
//   {
//     id: "Q10", type: "filter",
//     label: "Subpop filter: indx (614 records)",
//     note: "Manticore: exact facet_subpopulation='indx'. MongoDB/Atlas: text query — 'indx' is an unambiguous token so counts match.",
//     manticore: { subpopulation: "indx" },
//     mongo:     { q: "indx" },
//     atlas:     { q: "indx" },
//     atlasOk: true,
//   },

//   // ── Combined: prefix + attribute filter ───────────────────────────────────
//   // Manticore uses `designation` (MATCH scoped to @name/@accession_name) ANDed
//   // with the exact facet filter — consistent with correctness bench Q10 which
//   // verifies the 85-record result. MongoDB and Atlas receive only the text
//   // component; their counts will be higher because they cannot apply the facet.
//   {
//     id: "Q11", type: "combined",
//     label: "Prefix 'ir' + Philippines (Manticore: 85)",
//     note: "Manticore uses designation param (field-scoped to @name/@accession_name) ANDed with exact country facet — retrieves 85 records. MongoDB/Atlas receive text query only (no facet filter) so their counts reflect the full 'ir' prefix result set.",
//     manticore: { designation: "ir", country: "Philippines" },
//     mongo:     { q: "ir" },
//     atlas:     { q: "ir" },
//     atlasOk: true,
//   },
//   {
//     id: "Q12", type: "combined",
//     label: "Prefix 'pin' + subpop=indx (Manticore: 2)",
//     note: "Manticore uses designation param ANDed with exact subpopulation facet. MongoDB/Atlas receive text query only.",
//     manticore: { designation: "pin", subpopulation: "indx" },
//     mongo:     { q: "pin" },
//     atlas:     { q: "pin" },
//     atlasOk: true,
//   },

//   // ── Quantitative range (Manticore only) ────────────────────────────────────
//   // MongoDB and Atlas do not expose structured numeric filter endpoints in this
//   // framework. Latency is measured for Manticore only.
//   {
//     id: "Q13", type: "range",
//     label: "Range: grwt100 3–5 (374 records)",
//     manticore: { grwt100_min: 3, grwt100_max: 5 },
//     mongo: null, atlas: null, atlasOk: false,
//   },
//   {
//     id: "Q14", type: "range",
//     label: "Range: hdg_80head 80–90 (447 records)",
//     manticore: { hdg_80head_min: 80, hdg_80head_max: 90 },
//     mongo: null, atlas: null, atlasOk: false,
//   },
//   {
//     id: "Q15", type: "range",
//     label: "Range: plt_post 30–50 (235 records)",
//     manticore: { plt_post_min: 30, plt_post_max: 50 },
//     mongo: null, atlas: null, atlasOk: false,
//   },

//   // ── Categorical phenotype (Manticore only) ─────────────────────────────────
//   {
//     id: "Q16", type: "categorical",
//     label: "Cat: pth_v2=5 (704 records)",
//     manticore: { pth_v2: "5" },
//     mongo: null, atlas: null, atlasOk: false,
//   },
//   {
//     id: "Q17", type: "categorical",
//     label: "Cat: awpr_repro=1 (266 records)",
//     manticore: { awpr_repro: "1" },
//     mongo: null, atlas: null, atlasOk: false,
//   },
//   {
//     id: "Q18", type: "categorical",
//     label: "Cat: endo=1 (1965 records)",
//     manticore: { endo: "1" },
//     mongo: null, atlas: null, atlasOk: false,
//   },

//   // ── Multi-filter (Manticore only) ──────────────────────────────────────────
//   {
//     id: "Q19", type: "multi",
//     label: "Multi: Philippines + awpr_repro=1 (18 records)",
//     manticore: { country: "Philippines", awpr_repro: "1" },
//     mongo: null, atlas: null, atlasOk: false,
//   },
//   {
//     id: "Q20", type: "multi",
//     label: "Multi: 'ir' + Philippines + pth_v2=5",
//     note: "Uses q param for text component (broad keyword) ANDed with exact facet and categorical filters.",
//     manticore: { q: "ir", country: "Philippines", pth_v2: "5" },
//     mongo: null, atlas: null, atlasOk: false,
//   },
// ];

// // ---------------------------------------------------------------------------
// // Helpers
// // ---------------------------------------------------------------------------
// function percentile(arr, p) {
//   const sorted = [...arr].sort((a, b) => a - b);
//   return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];
// }

// async function timedRequest(fn) {
//   const start = performance.now();
//   const res = await fn();
//   return { elapsed: performance.now() - start, res };
// }

// async function runBench(fn) {
//   // Warmup — discard cold-start latency
//   for (let i = 0; i < WARMUP; i++) {
//     try { await fn(); } catch (_) {}
//   }

//   const times = [];
//   let n = 0;

//   for (let i = 0; i < RUNS; i++) {
//     const { elapsed, res } = await timedRequest(fn);
//     times.push(elapsed);
//     // Capture result count from first timed run
//     if (i === 0) {
//       const d = res?.data;
//       n = d?.total ?? d?.results?.length ?? (Array.isArray(d) ? d.length : 0);
//     }
//   }

//   const avg = times.reduce((a, b) => a + b, 0) / times.length;
//   return {
//     avg,
//     min: Math.min(...times),
//     p95: percentile(times, 95),
//     max: Math.max(...times),
//     stddev: +Math.sqrt(times.reduce((s, t) => s + (t - avg) ** 2, 0) / times.length).toFixed(2),
//     n,
//   };
// }

// const get = (url, params) => axios.get(url, { params });

// // ---------------------------------------------------------------------------
// // Main
// // ---------------------------------------------------------------------------
// const results = [];

// console.log(`Latency Benchmark — ${RUNS} runs + ${WARMUP} warmup`);
// console.log(`Dataset: 3,000 Rice Genomes (3K RG)\n`);

// for (const tc of TEST_CASES) {
//   process.stdout.write(`${tc.id} ${tc.label}... `);
//   const row = { id: tc.id, type: tc.type, label: tc.label };
//   if (tc.note) row.note = tc.note;

//   // Manticore
//   const m = await runBench(() => get(MANTICORE_URL, tc.manticore));
//   row.manticore = {
//     avg_ms:    +m.avg.toFixed(2),
//     min_ms:    +m.min.toFixed(2),
//     p95_ms:    +m.p95.toFixed(2),
//     max_ms:    +m.max.toFixed(2),
//     stddev_ms: m.stddev,
//     n: m.n,
//   };

//   // MongoDB Native
//   if (tc.mongo) {
//     const mg = await runBench(() => get(MONGO_URL, tc.mongo));
//     row.mongo = {
//       avg_ms:    +mg.avg.toFixed(2),
//       min_ms:    +mg.min.toFixed(2),
//       p95_ms:    +mg.p95.toFixed(2),
//       max_ms:    +mg.max.toFixed(2),
//       stddev_ms: mg.stddev,
//       n: mg.n,
//     };
//   } else {
//     row.mongo = null;
//   }

//   // Atlas Search
//   if (tc.atlasOk && tc.atlas) {
//     const at = await runBench(() => get(ATLAS_URL, tc.atlas));
//     row.atlas = {
//       avg_ms:    +at.avg.toFixed(2),
//       min_ms:    +at.min.toFixed(2),
//       p95_ms:    +at.p95.toFixed(2),
//       max_ms:    +at.max.toFixed(2),
//       stddev_ms: at.stddev,
//       n: at.n,
//     };
//   } else {
//     row.atlas = null;
//   }

//   results.push(row);
//   console.log(
//     `done  Manticore avg=${row.manticore.avg_ms}ms p95=${row.manticore.p95_ms}ms n=${row.manticore.n}`
//   );
// }

// // ---------------------------------------------------------------------------
// // Console summary table
// // ---------------------------------------------------------------------------
// console.log("\n\n=== RESULTS (avg ms / p95 ms / n) ===\n");
// const p = (s, n) => String(s ?? "").padEnd(n);

// console.log(
//   p("ID",   4),
//   p("Type", 11),
//   p("Label", 42),
//   p("Manticore",  24),
//   p("MongoDB",    24),
//   p("Atlas",      24)
// );
// console.log("-".repeat(133));

// for (const r of results) {
//   const fmt = (s) => s
//     ? `${s.avg_ms}/${s.p95_ms}ms n=${s.n}`
//     : "N/A (unsupported)";
//   console.log(
//     p(r.id,   4),
//     p(r.type, 11),
//     p(r.label, 42),
//     p(fmt(r.manticore), 24),
//     p(fmt(r.mongo),     24),
//     p(fmt(r.atlas),     24)
//   );
// }

// // ---------------------------------------------------------------------------
// // Save JSON
// // ---------------------------------------------------------------------------
// fs.writeFileSync("latency_results.json", JSON.stringify({
//   meta: {
//     run_at:  new Date().toISOString(),
//     dataset: "3K Rice Genomes",
//     runs:    RUNS,
//     warmup:  WARMUP,
//     note: [
//       "Latency measured client-side (Node.js performance.now()) including HTTP",
//       "round-trip to localhost. Server-internal elapsed_ms is not used so all",
//       "engines are compared on the same basis.",
//       "Prefix queries (Q01–Q05) use q= (broad keyword scan) for all engines.",
//       "Combined queries (Q11, Q12) use designation= for Manticore (field-scoped",
//       "to @name/@accession_name) to match correctness bench behaviour; MongoDB",
//       "and Atlas receive only the text component — counts differ intentionally.",
//       "Range and categorical queries (Q13–Q20) are Manticore-only because MongoDB",
//       "and Atlas do not expose equivalent structured filter endpoints here.",
//     ].join(" "),
//   },
//   results,
// }, null, 2));

// console.log("\nSaved → latency_results.json");

/**
 * bench_latency.js
 * ----------------
 * Measures client-side query latency across Manticore, MongoDB Native,
 * and Atlas Search. Uses the actual 3K Rice Genomes dataset.
 *
 * Run: node bench_latency.js
 * Output: latency_results.json
 *
 * NOTE on Atlas endpoint: update ATLAS_URL below to match your service route.
 */

import axios from "axios";
import fs from "fs";

const VARIETY_SERVICE = "http://localhost:5004";
const ATLAS_URL   = `${VARIETY_SERVICE}/varieties/atlas-search`;
const MANTICORE_URL = `${VARIETY_SERVICE}/varieties/search`;
const MONGO_URL     = `${VARIETY_SERVICE}/varieties/mongo-search`;

const RUNS   = 30;
const WARMUP = 5;

const TEST_CASES = [
  {
    id: "Q01", type: "prefix", label: "Prefix 'ir' (107 expected)",
    manticore: { q: "ir" },
    mongo:     { q: "ir" },
    atlas:     { q: "ir" },
    atlasOk: true,
  },
  {
    id: "Q02", type: "prefix", label: "Prefix 'sin' (6 expected)",
    manticore: { q: "sin" },
    mongo:     { q: "sin" },
    atlas:     { q: "sin" },
    atlasOk: true,
  },
  {
    id: "Q03", type: "prefix", label: "Prefix 'mal' (10 expected)",
    manticore: { q: "mal" },
    mongo:     { q: "mal" },
    atlas:     { q: "mal" },
    atlasOk: true,
  },
  {
    id: "Q04", type: "prefix", label: "Prefix 'pin' (8 expected)",
    manticore: { q: "pin" },
    mongo:     { q: "pin" },
    atlas:     { q: "pin" },
    atlasOk: true,
  },
  {
    id: "Q05", type: "prefix", label: "Prefix 'gen' (5 expected)",
    manticore: { q: "gen" },
    mongo:     { q: "gen" },
    atlas:     { q: "gen" },
    atlasOk: true,
  },
  {
    id: "Q06", type: "keyword", label: "Keyword 'philippines' (229 expected)",
    manticore: { q: "philippines" },
    mongo:     { q: "philippines" },
    atlas:     { q: "philippines" },
    atlasOk: true,
  },
  {
    id: "Q07", type: "keyword", label: "Keyword 'ind3' (subpop keyword)",
    manticore: { q: "ind3" },
    mongo:     { q: "ind3" },
    atlas:     { q: "ind3" },
    atlasOk: true,
  },
  {
    id: "Q08", type: "keyword", label: "Keyword 'indx' (614 expected)",
    manticore: { q: "indx" },
    mongo:     { q: "indx" },
    atlas:     { q: "indx" },
    atlasOk: true,
  },
  {
    id: "Q09", type: "filter", label: "Country: Philippines (229 records)",
    manticore: { country: "Philippines" },
    mongo:     { q: "Philippines" },
    atlas:     { q: "Philippines" },
    atlasOk: true,
    note: "MongoDB/Atlas use text query; Manticore uses exact facet filter",
  },
  {
    id: "Q10", type: "filter", label: "Subpop: indx (614 records)",
    manticore: { subpopulation: "indx" },
    mongo:     { q: "indx" },
    atlas:     { q: "indx" },
    atlasOk: true,
    note: "MongoDB/Atlas use text query; Manticore uses exact facet filter",
  },
  {
    id: "Q11", type: "combined", label: "Prefix 'ir' + Philippines (85 in Manticore)",
    manticore: { q: "ir", country: "Philippines" },
    mongo:     { q: "ir" },
    atlas:     { q: "ir" },
    atlasOk: true,
    note: "MongoDB/Atlas run without country filter — result counts will differ",
  },
  {
    id: "Q12", type: "combined", label: "Prefix 'pin' + subpop=indx",
    manticore: { q: "pin", subpopulation: "indx" },
    mongo:     { q: "pin" },
    atlas:     { q: "pin" },
    atlasOk: true,
    note: "MongoDB/Atlas run without subpop filter",
  },
  {
    id: "Q13", type: "range", label: "Range: grwt100 3–5 (374 records)",
    manticore: { grwt100_min: 3, grwt100_max: 5 },
    mongo: null, atlas: null, atlasOk: false,
  },
  {
    id: "Q14", type: "range", label: "Range: hdg_80head 80–90 (447 records)",
    manticore: { hdg_80head_min: 80, hdg_80head_max: 90 },
    mongo: null, atlas: null, atlasOk: false,
  },
  {
    id: "Q15", type: "range", label: "Range: plt_post 30–50 (235 records)",
    manticore: { plt_post_min: 30, plt_post_max: 50 },
    mongo: null, atlas: null, atlasOk: false,
  },
  {
    id: "Q16", type: "categorical", label: "Cat: pth_v2=5 (704 records)",
    manticore: { pth_v2: "5" },
    mongo: null, atlas: null, atlasOk: false,
  },
  {
    id: "Q17", type: "categorical", label: "Cat: awpr_repro=1 (266 records)",
    manticore: { awpr_repro: "1" },
    mongo: null, atlas: null, atlasOk: false,
  },
  {
    id: "Q18", type: "categorical", label: "Cat: endo=1 (1965 records)",
    manticore: { endo: "1" },
    mongo: null, atlas: null, atlasOk: false,
  },
  {
    id: "Q19", type: "multi", label: "Multi: Philippines + awpr_repro=1 (18 records)",
    manticore: { country: "Philippines", awpr_repro: "1" },
    mongo: null, atlas: null, atlasOk: false,
  },
  {
    id: "Q20", type: "multi", label: "Multi: 'ir' + Philippines + pth_v2=5",
    manticore: { q: "ir", country: "Philippines", pth_v2: "5" },
    mongo: null, atlas: null, atlasOk: false,
  },
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function percentile(arr, p) {
  const sorted = [...arr].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];
}

function stddev(arr) {
  const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
  const variance = arr.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / arr.length;
  return Math.sqrt(variance);
}

async function timedRequest(fn) {
  const start = performance.now();
  const res = await fn();
  return { elapsed: performance.now() - start, res };
}

async function runBench(fn) {
  for (let i = 0; i < WARMUP; i++) {
    try { await fn(); } catch (_) {}
  }

  const times = [];
  let n = 0;

  for (let i = 0; i < RUNS; i++) {
    const { elapsed, res } = await timedRequest(fn);
    times.push(elapsed);
    if (i === 0) {
      const d = res?.data;
      n = d?.total ?? d?.results?.length ?? (Array.isArray(d) ? d.length : 0);
    }
  }

  return {
    avg: times.reduce((a, b) => a + b, 0) / times.length,
    min: Math.min(...times),
    p95: percentile(times, 95),
    max: Math.max(...times),
    sd: stddev(times),
    n,
    times, // raw times added
  };
}

const get = (url, params) => axios.get(url, { params });

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
const results = [];

console.log(`Latency Benchmark — ${RUNS} runs + ${WARMUP} warmup`);
console.log(`Dataset: 3,000 Rice Genomes (3K RG)\n`);

for (const tc of TEST_CASES) {
  process.stdout.write(`${tc.id} ${tc.label}... `);
  const row = { id: tc.id, type: tc.type, label: tc.label };
  if (tc.note) row.note = tc.note;

  // Manticore
  const m = await runBench(() => get(MANTICORE_URL, tc.manticore));
  row.manticore = {
    avg_ms:    +m.avg.toFixed(2),
    min_ms:    +m.min.toFixed(2),
    p95_ms:    +m.p95.toFixed(2),
    max_ms:    +m.max.toFixed(2),
    stddev_ms: +m.sd.toFixed(2),
    n: m.n,
    raw_ms: m.times.map(t => +t.toFixed(2)), // raw times
  };

  // MongoDB Native
  if (tc.mongo) {
    const mg = await runBench(() => get(MONGO_URL, tc.mongo));
    row.mongo = {
      avg_ms:    +mg.avg.toFixed(2),
      min_ms:    +mg.min.toFixed(2),
      p95_ms:    +mg.p95.toFixed(2),
      max_ms:    +mg.max.toFixed(2),
      stddev_ms: +mg.sd.toFixed(2),
      n: mg.n,
      raw_ms: mg.times.map(t => +t.toFixed(2)), // raw times
    };
  } else {
    row.mongo = null;
  }

  // Atlas Search
  if (tc.atlasOk && tc.atlas) {
    const at = await runBench(() => get(ATLAS_URL, tc.atlas));
    row.atlas = {
      avg_ms:    +at.avg.toFixed(2),
      min_ms:    +at.min.toFixed(2),
      p95_ms:    +at.p95.toFixed(2),
      max_ms:    +at.max.toFixed(2),
      stddev_ms: +at.sd.toFixed(2),
      n: at.n,
      raw_ms: at.times.map(t => +t.toFixed(2)), // raw times
    };
  } else {
    row.atlas = null;
  }

  results.push(row);
  console.log(`done (Manticore avg=${row.manticore.avg_ms}ms n=${row.manticore.n})`);
}

// ---------------------------------------------------------------------------
// Console table
// ---------------------------------------------------------------------------
console.log("\n\n=== RESULTS (avg ms / p95 ms / n) ===\n");
const p = (s, n) => String(s ?? "").padEnd(n);

console.log(
  p("ID", 4), p("Type", 11), p("Label", 40),
  p("Manticore", 22), p("MongoDB", 22), p("Atlas", 22)
);
console.log("-".repeat(125));

for (const r of results) {
  const fmt = (s) => s
    ? `${s.avg_ms}/${s.p95_ms}ms n=${s.n}`
    : "N/A (unsupported)";
  console.log(
    p(r.id, 4), p(r.type, 11), p(r.label, 40),
    p(fmt(r.manticore), 22), p(fmt(r.mongo), 22), p(fmt(r.atlas), 22)
  );
}

fs.writeFileSync("latency_results.json", JSON.stringify(results, null, 2));
console.log("\nSaved → latency_results.json");