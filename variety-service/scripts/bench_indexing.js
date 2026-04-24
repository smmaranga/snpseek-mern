/**
 * bench_indexing.js
 * -----------------
 * Measures bulk-insert indexing time for Manticore, MongoDB Local, and Atlas.
 *
 * Your accessions.json is NDJSON format (one JSON object per line).
 *
 * Run: node scripts/bench_indexing.js
 * Output: indexing_results.json
 *
 * BEFORE RUNNING:
 *   - accessions.json must be in the variety-service root folder
 *   - For Manticore: variety_index_3k must already exist
 *   - For MongoDB Local: mongod must be running on localhost:27017
 *   - For Atlas: MONGO_URI must be set in .env
 */

import axios from "axios";
import mongoose from "mongoose";
import fs from "fs";
import dotenv from "dotenv";
dotenv.config();

const MANTICORE_SQL   = "http://localhost:9308/sql?mode=raw";
const MANTICORE_INDEX = "variety_index_3k";
const BATCH_SIZE      = 500;
const RUNS            = 5;

// ---------------------------------------------------------------------------
// Load NDJSON
// ---------------------------------------------------------------------------
function loadNDJSON(path) {
  return fs.readFileSync(path, "utf-8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));
}

const DATA_PATH = "./accessions.json";
if (!fs.existsSync(DATA_PATH)) {
  console.error(`accessions.json not found at ${DATA_PATH}`);
  console.error("Export it with: mongoexport --uri $MONGO_URI --collection varieties --out accessions.json");
  process.exit(1);
}

const data = loadNDJSON(DATA_PATH);
console.log(`Loaded ${data.length} records (NDJSON)\n`);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function esc(s) {
  return String(s ?? "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

function avg(arr) {
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

async function sqlPost(sql) {
  return axios.post(MANTICORE_SQL, sql, {
    headers: { "Content-Type": "text/plain" },
  });
}

// ---------------------------------------------------------------------------
// Manticore — TRUNCATE then bulk INSERT
// ---------------------------------------------------------------------------
async function benchManticore() {
  await sqlPost(`TRUNCATE TABLE ${MANTICORE_INDEX}`);

  const start = performance.now();

  for (let i = 0; i < data.length; i += BATCH_SIZE) {
    const batch = data.slice(i, i + BATCH_SIZE);

    const vals = batch.map((r) => {
      const n = (v) => (v != null && !isNaN(v) ? v : 0);
      return (
        `('${esc(r.iris_id)}','${esc(r.name)}','${esc(r.accession)}',` +
        `'${esc(r.accession_name)}','${esc(r.country)}','${esc(r.subpopulation)}',` +
        `'${esc(r.source)}','${esc(r.keywords)}','${esc(r.facet_country)}',` +
        `'${esc(r.facet_subpopulation)}','${esc(r.scent)}','${esc(r.awpr_repro)}',` +
        `'${esc(r.endo)}','${esc(r.spkf_v2)}','${esc(r.lsen_v2)}',` +
        `'${esc(r.pth_v2)}','${esc(r.noco_rev)}','${esc(r.ligsh_v2)}',` +
        `${n(r.grwt100)},${n(r.cult_repro)},${n(r.cudi_repro)},${n(r.cuno_repro)},` +
        `${n(r.fllt)},${n(r.flwd)},${n(r.grlt)},${n(r.grwd)},` +
        `${n(r.hdg_80head)},${n(r.liglt)},${n(r.llt)},${n(r.lwd)},` +
        `${n(r.plt_post)},${n(r.pno)},${n(r.sdht)})`
      );
    }).join(",");

    await sqlPost(
      `INSERT INTO ${MANTICORE_INDEX} (` +
      `iris_id,name,accession,accession_name,country,subpopulation,source,keywords,` +
      `facet_country,facet_subpopulation,scent,awpr_repro,endo,spkf_v2,lsen_v2,` +
      `pth_v2,noco_rev,ligsh_v2,` +
      `grwt100,cult_repro,cudi_repro,cuno_repro,fllt,flwd,grlt,grwd,` +
      `hdg_80head,liglt,llt,lwd,plt_post,pno,sdht` +
      `) VALUES ${vals}`
    );
  }

  return performance.now() - start;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main() {
  console.log(`Indexing Benchmark — ${RUNS} runs, ${data.length} records, batch ${BATCH_SIZE}\n`);

  // --- Manticore ---
  console.log("--- Manticore ---");
  console.log("Index is truncated automatically between runs.\n");

  const mTimes = [];
  for (let i = 0; i < RUNS; i++) {
    process.stdout.write(`  Run ${i + 1}/${RUNS}... `);
    const t = await benchManticore();
    mTimes.push(t);
    console.log(`${t.toFixed(0)} ms`);
  }
  const mAvg = avg(mTimes);
  console.log(`  → avg: ${mAvg.toFixed(0)} ms | range: ${Math.min(...mTimes).toFixed(0)}–${Math.max(...mTimes).toFixed(0)} ms\n`);

  // --- MongoDB Local ---
  console.log("--- MongoDB Local (localhost:27017) ---");

  const mongoLocalConn = await mongoose.createConnection("mongodb://localhost:27017/snpmern-bench").asPromise();
  const mgTimes = [];

  for (let i = 0; i < RUNS; i++) {
    process.stdout.write(`  Run ${i + 1}/${RUNS}... `);
    const col = mongoLocalConn.db.collection("varieties_bench");
    await col.deleteMany({});

    const start = performance.now();
    for (let j = 0; j < data.length; j += BATCH_SIZE) {
      await col.insertMany(data.slice(j, j + BATCH_SIZE), { ordered: false });
    }
    const t = performance.now() - start;
    mgTimes.push(t);
    console.log(`${t.toFixed(0)} ms`);
  }

  const mgAvg = avg(mgTimes);
  console.log(`  → avg: ${mgAvg.toFixed(0)} ms | range: ${Math.min(...mgTimes).toFixed(0)}–${Math.max(...mgTimes).toFixed(0)} ms\n`);

  await mongoLocalConn.close();

  // --- Atlas ---
  console.log("--- Atlas Search (varieties_bench collection) ---");

  const atlasConn = await mongoose.createConnection(process.env.MONGO_URI).asPromise();
  const atlasTimes = [];

  for (let i = 0; i < RUNS; i++) {
    process.stdout.write(`  Run ${i + 1}/${RUNS}... `);
    const col = atlasConn.db.collection("varieties_bench");
    await col.deleteMany({});

    const start = performance.now();
    for (let j = 0; j < data.length; j += BATCH_SIZE) {
      await col.insertMany(data.slice(j, j + BATCH_SIZE), { ordered: false });
    }
    const t = performance.now() - start;
    atlasTimes.push(t);
    console.log(`${t.toFixed(0)} ms`);
  }

  const atAvg = avg(atlasTimes);
  console.log(`  → avg: ${atAvg.toFixed(0)} ms | range: ${Math.min(...atlasTimes).toFixed(0)}–${Math.max(...atlasTimes).toFixed(0)} ms\n`);

  await atlasConn.close();

  // ---------------------------------------------------------------------------
  // Save
  // ---------------------------------------------------------------------------
  const output = {
    meta: {
      records: data.length,
      batch_size: BATCH_SIZE,
      runs: RUNS,
      note: "Client-side timing from Node.js. Manticore uses TRUNCATE between runs. MongoDB Local uses localhost:27017. Atlas uses cloud URI from MONGO_URI.",
    },
    results: {
      manticore: {
        times_ms: mTimes.map((t) => +t.toFixed(0)),
        avg_ms: +mAvg.toFixed(0),
        min_ms: +Math.min(...mTimes).toFixed(0),
        max_ms: +Math.max(...mTimes).toFixed(0),
        per_record_ms: +(mAvg / data.length).toFixed(3),
      },
      mongodb: {
        note: "Local MongoDB instance (localhost:27017)",
        times_ms: mgTimes.map((t) => +t.toFixed(0)),
        avg_ms: +mgAvg.toFixed(0),
        min_ms: +Math.min(...mgTimes).toFixed(0),
        max_ms: +Math.max(...mgTimes).toFixed(0),
        per_record_ms: +(mgAvg / data.length).toFixed(3),
      },
      atlas: {
        note: "Atlas cloud instance via MONGO_URI, network overhead included",
        times_ms: atlasTimes.map((t) => +t.toFixed(0)),
        avg_ms: +atAvg.toFixed(0),
        min_ms: +Math.min(...atlasTimes).toFixed(0),
        max_ms: +Math.max(...atlasTimes).toFixed(0),
        per_record_ms: +(atAvg / data.length).toFixed(3),
      },
    },
  };

  fs.writeFileSync("indexing_results.json", JSON.stringify(output, null, 2));
  console.log("Saved → indexing_results.json");
}

main().catch(console.error);