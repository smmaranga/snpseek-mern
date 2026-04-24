/**
 * reindexVarieties.js
 * -------------------
 * Reindexes 3K rice varieties from MongoDB into Manticore variety_index_3k.
 *
 * Key design decisions:
 *
 * 1. prefix_fields='name,accession_name'  (narrowed from previous version)
 *    Previously included 'iris_id' and 'keywords', which caused prefix
 *    expansion to bleed across field-scoped MATCH clauses. For example,
 *    MATCH('@name ir* | @accession_name ir*') would also match records whose
 *    iris_id or keywords field contained tokens starting with 'ir' (e.g. IRIS
 *    IDs, IRGC codes). Narrowing prefix_fields to name,accession_name ensures
 *    that designation-scoped prefix queries return only records whose variety
 *    name or accession_name actually starts with the given prefix.
 *
 * 2. min_prefix_len='1'  (retained)
 *    Allows single-character prefix queries. Short prefixes like 'CX' work
 *    correctly because CX-series varieties have 'CX' in their name field.
 *
 * 3. iris_id stored as both text and string columns
 *    - iris_id (text):     used in MATCH('@iris_id ...') for prefix autocomplete
 *    - iris_id_str (string): used in WHERE iris_id_str='...' for exact lookup
 *
 * 4. Numeric fields (float): Manticore float columns do not support NULL;
 *    missing values are stored as 0.
 *
 * After running this script, re-run bench_correctness.js to verify that
 * Q10 (Prefix 'ir' + Philippines) now returns exactly 85 records.
 *
 * Run: node reindexVarieties.js
 */

import mongoose from "mongoose";
import axios from "axios";

const MONGO_URI     = "mongodb+srv://snpmern:snpmern@snp.nmb3w1o.mongodb.net/snpmern-variety";
const MANTICORE_SQL = "http://localhost:9308/cli";
const INDEX_NAME    = "variety_index_3k";

const QUANT_TRAITS = [
  { field: "grwt100" }, { field: "cult_repro" }, { field: "cudi_repro" },
  { field: "cuno_repro" }, { field: "fllt" }, { field: "flwd" },
  { field: "grlt" }, { field: "grwd" }, { field: "hdg_80head" },
  { field: "liglt" }, { field: "llt" }, { field: "lwd" },
  { field: "plt_post" }, { field: "pno" }, { field: "sdht" },
];

const CAT_TRAITS = [
  { field: "scent" }, { field: "awpr_repro" }, { field: "endo" },
  { field: "spkf_v2" }, { field: "lsen_v2" }, { field: "pth_v2" },
  { field: "noco_rev" }, { field: "ligsh_v2" },
];

function esc(val) {
  if (val === null || val === undefined) return "";
  return String(val).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

function toFloat(val) {
  if (val === null || val === undefined || val === "") return 0;
  const n = parseFloat(val);
  return Number.isNaN(n) ? 0 : n;
}

function titleCase(str = "") {
  return String(str).replace(/\w\S*/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
}

async function sql(query) {
  const res = await axios.post(MANTICORE_SQL, query, {
    headers: { "Content-Type": "text/plain" },
    timeout: 60000,
  });
  // Manticore returns HTTP 200 even on SQL errors — check body
  if (res.data && typeof res.data === "string" && res.data.toLowerCase().includes("error")) {
    throw new Error(res.data);
  }
  return res;
}

function buildCreateTable() {
  const quantCols = QUANT_TRAITS.map((t) => `    ${t.field} float`).join(",\n");
  const catCols   = CAT_TRAITS.map((t)   => `    ${t.field} string`).join(",\n");

  return `
CREATE TABLE ${INDEX_NAME} (
    id                  bigint,
    iris_id             text,
    iris_id_str         string,
    name                text,
    accession           text,
    accession_name      text,
    country             text,
    subpopulation       text,
    keywords            text,
    facet_country       string attribute,
    facet_subpopulation string,
    source              string,
${catCols},
${quantCols}
) min_prefix_len='1' prefix_fields='name,accession_name'
  `.trim();
  // NOTE: prefix_fields deliberately excludes 'iris_id' and 'keywords'.
  // - iris_id prefix search is handled by MATCH('@iris_id ...') which uses
  //   the standard (non-prefix) inverted index token matching for IRIS IDs.
  //   IRIS IDs are stored as complete tokens (e.g. "IRIS 313-10000") so
  //   exact and trailing-wildcard matches work without prefix expansion.
  // - keywords is a broad catch-all field used only for keyword queries
  //   (q= param → @keywords). Prefix expansion on keywords would cause
  //   short prefixes like 'ir' to match nearly every record.
}

async function main() {
  await mongoose.connect(MONGO_URI);
  console.log("Connected to MongoDB");

  const Variety = mongoose.model(
    "Variety",
    new mongoose.Schema({}, { collection: "varieties", strict: false })
  );

  const mongoCount = await Variety.countDocuments();
  console.log(`Mongo count: ${mongoCount.toLocaleString()}`);

  const docs = await Variety.find({}).lean();
  console.log(`Fetched ${docs.length.toLocaleString()} varieties`);

  // Drop existing index
  try {
    await axios.post(MANTICORE_SQL, `DROP TABLE IF EXISTS ${INDEX_NAME}`, {
      headers: { "Content-Type": "text/plain" }, timeout: 10000,
    });
    console.log("Dropped existing index.");
  } catch (err) {
    console.warn("Drop warning:", err.message);
  }

  // Create index with corrected prefix_fields
  try {
    await sql(buildCreateTable());
    console.log("Index created.");
    console.log(`  prefix_fields: name, accession_name  (iris_id and keywords excluded)`);
  } catch (err) {
    console.error("Error creating index:", err.message);
    process.exit(1);
  }

  const quantFields = QUANT_TRAITS.map((t) => t.field).join(", ");
  const catFields   = CAT_TRAITS.map((t)   => t.field).join(", ");

  let id = 1, success = 0, failed = 0;

  for (const v of docs) {
    const country      = titleCase(v.country ?? "");
    const catTraitText = CAT_TRAITS.map((t) => v[t.field]).filter(Boolean).join(" ");
    const keywords     =
      v.keywords ||
      [v.name, v.accession_name, v.accession, country, v.subpopulation, v.iris_id, catTraitText]
        .filter(Boolean).join(" ");

    const quantValues = QUANT_TRAITS.map((t) => toFloat(v[t.field])).join(", ");
    const catValues   = CAT_TRAITS.map((t)   => `'${esc(v[t.field])}'`).join(", ");

    const query = `
INSERT INTO ${INDEX_NAME}
    (id, iris_id, iris_id_str, name, accession, accession_name, country, subpopulation,
     keywords, facet_country, facet_subpopulation, source, ${catFields}, ${quantFields})
VALUES (
    ${id},
    '${esc(v.iris_id)}',
    '${esc(v.iris_id)}',
    '${esc(v.name)}',
    '${esc(v.accession)}',
    '${esc(v.accession_name)}',
    '${esc(country)}',
    '${esc(v.subpopulation)}',
    '${esc(keywords)}',
    '${esc(country)}',
    '${esc(v.subpopulation)}',
    '${esc(v.source || "3k")}',
    ${catValues},
    ${quantValues}
)`.trim();

    try {
      await sql(query);
      success++;
      if (success % 250 === 0) console.log(`Indexed ${success}/${docs.length}`);
    } catch (err) {
      failed++;
      console.error(`Failed id ${id} (${v.iris_id}):`, err.message.slice(0, 120));
    }
    id++;
  }

  console.log(`\n✓ Indexed ${success.toLocaleString()}/${docs.length.toLocaleString()} into ${INDEX_NAME}`);
  console.log(`✗ Failed: ${failed.toLocaleString()}`);

  // Verify count
  try {
    const verify = await axios.post(MANTICORE_SQL, `SELECT COUNT(*) FROM ${INDEX_NAME}`, {
      headers: { "Content-Type": "text/plain" },
    });
    console.log("Manticore count check:", verify.data);
  } catch (err) {
    console.warn("Count check failed:", err.message);
  }

  console.log("\nReindex complete. Run bench_correctness.js to verify Q10 now returns 85 records.");
  process.exit(0);
}

main().catch((err) => { console.error(err); process.exit(1); });