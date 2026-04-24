/**
 * reindex1k1rg.js
 * Reindexes 163 PH varieties from MongoDB into Manticore variety_index_1k1rg,
 * enriched with quantitative and categorical trait data from the Excel dataset.
 *
 * What changed from the previous version:
 *   - Index schema now includes 15 quantitative trait fields (float attributes)
 *     for numeric range filtering (e.g. WHERE cult_repro BETWEEN 50 AND 120)
 *   - Index schema includes key categorical trait fields as string attributes
 *     for faceted filtering (e.g. scent, awn presence, endosperm type)
 *   - Trait data is loaded from the Excel file and joined to each MongoDB
 *     variety by IRIS ID (normalized: underscore → space)
 *   - keywords field is extended to include trait-related text for full-text search
 *
 * Prerequisites:
 *   npm install mongoose axios xlsx
 *
 * Usage:
 *   node reindex1k1rg.js [--excel /path/to/163_accs_ph_origin_3krg-withTraits.xlsx]
 *
 * Default Excel path assumes the file is in the same directory as this script.
 */

import mongoose from "mongoose";
import axios from "axios";
import * as XLSX from "xlsx";
import path from "path";
import { fileURLToPath } from "url";

// ─── Config ──────────────────────────────────────────────────────────────────

const MONGO_URI = "mongodb://localhost:27017/Downloads";
const MANTICORE_SQL = "http://localhost:9308/cli";

// Resolve Excel path: CLI arg or default (same directory as this script)
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXCEL_PATH =
    process.argv.find((a) => a.startsWith("--excel="))?.split("=")[1] ??
    path.join(__dirname, "163_accs_ph_origin_3krg-withTraits.xlsx");

// ─── Quantitative traits (stored as FLOAT, support range queries) ─────────────
// Column names match the Excel headers in "variety X trait" sheet.
// Manticore field names are lowercased for consistency.
const QUANT_TRAITS = [
    { excel: "GRWT100",    field: "grwt100",    label: "100-grain weight (g)" },
    { excel: "CULT_REPRO", field: "cult_repro", label: "Culm/plant length (cm)" },
    { excel: "CUDI_REPRO", field: "cudi_repro", label: "Culm diameter (mm)" },
    { excel: "CUNO_REPRO", field: "cuno_repro", label: "Culm number at reproductive" },
    { excel: "FLLT",       field: "fllt",       label: "Flag leaf length (cm)" },
    { excel: "FLWD",       field: "flwd",       label: "Flag leaf width (cm)" },
    { excel: "GRLT",       field: "grlt",       label: "Grain length (mm)" },
    { excel: "GRWD",       field: "grwd",       label: "Grain width (mm)" },
    { excel: "HDG_80HEAD", field: "hdg_80head", label: "Days to 80% heading" },
    { excel: "LIGLT",      field: "liglt",      label: "Ligule length (mm)" },
    { excel: "LLT",        field: "llt",        label: "Leaf length (cm)" },
    { excel: "LWD",        field: "lwd",        label: "Leaf width (cm)" },
    { excel: "PLT_POST",   field: "plt_post",   label: "Panicle length (cm)" },
    { excel: "PNO",        field: "pno",        label: "Panicle number" },
    { excel: "SDHT",       field: "sdht",       label: "Seedling height (cm)" },
];

// ─── Categorical traits (stored as STRING, support faceted filtering) ─────────
// Selected subset: most meaningful for variety discovery/filtering.
const CAT_TRAITS = [
    { excel: "SCENT",      field: "scent",      label: "Scent" },
    { excel: "AWPR_REPRO", field: "awpr_repro", label: "Awn presence" },
    { excel: "ENDO",       field: "endo",       label: "Endosperm type" },
    { excel: "SPKF_V2",    field: "spkf_v2",    label: "Spikelet fertility" },
    { excel: "LSEN_V2",    field: "lsen_v2",    label: "Leaf senescence" },
    { excel: "PTH_V2",     field: "pth_v2",     label: "Panicle threshability" },
    { excel: "NOCO_REV",   field: "noco_rev",   label: "Node color" },
    { excel: "LIGSH_V2",   field: "ligsh_v2",   label: "Ligule shape" },
];

// ─── Helpers ─────────────────────────────────────────────────────────────────

function esc(val) {
    if (val === null || val === undefined) return "";
    return String(val).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

function toFloat(val) {
    if (val === null || val === undefined || val === "") return "NULL";
    const n = parseFloat(val);
    return isNaN(n) ? "NULL" : n;
}

async function sql(query) {
    return axios.post(MANTICORE_SQL, query, {
        headers: { "Content-Type": "text/plain" },
    });
}

// Normalize IRIS ID format: "IRIS_313-8383" → "IRIS 313-8383"
function normalizeIrisId(id = "") {
    return id.replace(/_/g, " ").trim();
}

// ─── Load trait data from Excel ───────────────────────────────────────────────

function loadTraitData(excelPath) {
    console.log(`Loading trait data from: ${excelPath}`);
    const wb = XLSX.readFile(excelPath);
    const ws = wb.Sheets["variety X trait"];
    if (!ws) throw new Error('Sheet "variety X trait" not found in Excel file.');

    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null });
    const headers = rows[0].map((h) => (h ? String(h).trim().toUpperCase() : null));

    // Build lookup: normalizedIrisId → trait values object
    const traitMap = new Map();
    for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        const irisRaw = row[headers.indexOf("IRIS_UNIQUE_ID")];
        if (!irisRaw) continue;
        const irisKey = normalizeIrisId(String(irisRaw));

        const traits = {};
        for (const t of QUANT_TRAITS) {
            const colIdx = headers.indexOf(t.excel);
            traits[t.excel] = colIdx >= 0 ? row[colIdx] : null;
        }
        for (const t of CAT_TRAITS) {
            const colIdx = headers.indexOf(t.excel);
            traits[t.excel] = colIdx >= 0 ? row[colIdx] : null;
        }
        traitMap.set(irisKey, traits);
    }

    console.log(`Loaded trait data for ${traitMap.size} accessions from Excel.`);
    return traitMap;
}

// ─── Build CREATE TABLE DDL ───────────────────────────────────────────────────

function buildCreateTable() {
    const quantCols = QUANT_TRAITS.map(
        (t) => `    ${t.field} float`
    ).join(",\n");
    const catCols = CAT_TRAITS.map(
        (t) => `    ${t.field} string`
    ).join(",\n");

    return `
CREATE TABLE IF NOT EXISTS variety_index_1k1rg (
    -- Core metadata (full-text searchable)
    iris_id      text,
    name         text,
    accession    text,
    country      text,
    subpopulation text,
    keywords     text,

    -- Facet attributes (string — fast exact/filter queries)
    facet_country       string,
    facet_subpopulation string,

    -- Categorical trait facets
${catCols},

    -- Quantitative trait attributes (float — range queries)
${quantCols}
) engine='columnar'
`.trim();
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
    // 1. Load Excel trait data
    const traitMap = loadTraitData(EXCEL_PATH);

    // 2. Connect to MongoDB
    await mongoose.connect(MONGO_URI);
    console.log("Connected to MongoDB (Downloads)");

    const Variety = mongoose.model(
        "Variety",
        new mongoose.Schema(
            {
                name: String,
                irisId: String,
                accession: String,
                country: String,
                subpopulation: String,
                snpSet: String,
                varietySet: String,
            },
            { collection: "varieties" }
        )
    );

    const docs = await Variety.find({}).lean();
    console.log(`Fetched ${docs.length} varieties from MongoDB`);

    // 3. Drop and recreate index with new schema
    console.log("Dropping existing index (if any)...");
    try {
        await sql("DROP TABLE IF EXISTS variety_index_1k1rg");
        console.log("Dropped variety_index_1k1rg");
    } catch (err) {
        console.warn("Drop warning:", err.response?.data || err.message);
    }

    console.log("Creating index with updated schema...");
    const ddl = buildCreateTable();
    try {
        await sql(ddl);
        console.log("Created variety_index_1k1rg");
    } catch (err) {
        console.error("Error creating index:", err.response?.data || err.message);
        process.exit(1);
    }

    // 4. Insert all varieties with joined trait data
    let id = 1;
    let success = 0;
    let traitMissCount = 0;

    for (const v of docs) {
        // Normalize MongoDB IRIS ID to match Excel key format
        const irisKey = normalizeIrisId(v.irisId ?? "");
        const traits = traitMap.get(irisKey);

        if (!traits) {
            traitMissCount++;
            console.warn(`  [WARN] No trait data found for IRIS ID: ${irisKey}`);
        }

        // Build keywords field for full-text search
        const catTraitValues = CAT_TRAITS
            .map((t) => (traits ? traits[t.excel] : null))
            .filter(Boolean)
            .join(" ");

        const keywords = [
            v.name,
            v.irisId,
            v.accession,
            v.country,
            v.subpopulation,
            v.snpSet,
            v.varietySet,
            catTraitValues,
        ]
            .filter(Boolean)
            .join(" ");

        // Build quantitative trait values
        const quantValues = QUANT_TRAITS
            .map((t) => toFloat(traits ? traits[t.excel] : null))
            .join(", ");

        // Build categorical trait values
        const catValues = CAT_TRAITS
            .map((t) => `'${esc(traits ? traits[t.excel] : null)}'`)
            .join(", ");

        // Build column list
        const quantFields = QUANT_TRAITS.map((t) => t.field).join(", ");
        const catFields = CAT_TRAITS.map((t) => t.field).join(", ");

        const query = `
INSERT INTO variety_index_1k1rg
    (id, iris_id, name, accession, country, subpopulation, keywords,
     facet_country, facet_subpopulation,
     ${catFields},
     ${quantFields})
VALUES (
    ${id},
    '${esc(v.irisId)}',
    '${esc(v.name)}',
    '${esc(v.accession)}',
    '${esc(v.country)}',
    '${esc(v.subpopulation)}',
    '${esc(keywords)}',
    '${esc(v.country)}',
    '${esc(v.subpopulation)}',
    ${catValues},
    ${quantValues}
)`.trim();

        try {
            await sql(query);
            success++;
        } catch (err) {
            console.error(`Error inserting id ${id} (${v.irisId}):`, err.response?.data || err.message);
        }
        id++;
    }

    console.log(`\n✓ Indexed ${success}/${docs.length} records into variety_index_1k1rg`);
    if (traitMissCount > 0) {
        console.warn(`  ${traitMissCount} varieties had no matching trait data in Excel.`);
    }
    console.log("Done.");
    process.exit(0);
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});