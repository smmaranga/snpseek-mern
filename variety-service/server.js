// import express from "express";
// import mongoose from "mongoose";
// import dotenv from "dotenv";
// import cors from "cors";
// import axios from "axios";

// dotenv.config();
// const app = express();
// app.use(express.json());
// app.use(cors());

// const MANTICORE_SQL = "http://localhost:9308/sql?mode=raw";
// const INDEX_3K = "variety_index_3k";

// mongoose.connect(process.env.MONGO_URI, { useNewUrlParser: true, useUnifiedTopology: true })
//     .then(() => console.log(`Variety Service Connected to ${process.env.MONGO_URI}`))
//     .catch(err => console.log(err));

// const VarietySchema = new mongoose.Schema({
//     iris_id: String, name: String, accession: String, accession_name: String,
//     country: String, subpopulation: String, source: String, keywords: String,
//     facet_country: String, facet_subpopulation: String,
//     scent: String, awpr_repro: String, endo: String, spkf_v2: String,
//     lsen_v2: String, pth_v2: String, noco_rev: String, ligsh_v2: String,
//     grwt100: Number, cult_repro: Number, cudi_repro: Number, cuno_repro: Number,
//     fllt: Number, flwd: Number, grlt: Number, grwd: Number, hdg_80head: Number,
//     liglt: Number, llt: Number, lwd: Number, plt_post: Number, pno: Number, sdht: Number,
// }, { collection: "varieties", strict: false });
// const Variety = mongoose.model("Variety", VarietySchema);

// // const db1k1rg = mongoose.createConnection("mongodb://localhost:27017/Downloads");
// // const Variety1k1rg = db1k1rg.model("Variety1k1rg", new mongoose.Schema({
// //     name: String, irisId: String, accession: String, country: String,
// //     subpopulation: String, snpSet: String, varietySet: String,
// // }, { collection: "varieties" }));

// // const dbAtlas = mongoose.createConnection("mongodb+srv://snpmern:snpmern@snp.nmb3w1o.mongodb.net/snpmern-1k1rg");
// // const VarietyAtlas = dbAtlas.model("VarietyAtlas", new mongoose.Schema({
// //     name: String, irisId: String, accession: String, country: String,
// //     subpopulation: String, snpSet: String, varietySet: String,
// // }, { collection: "varieties" }));

// function esc(str = "") {
//     return String(str).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
// }

// function normalizeRow(row) {
//     return {
//         ...row,
//         name: (row.name && row.name !== 'unknown') ? row.name : (row.accession_name || ""),
//         irisId: row.irisId || row.iris_id || "",
//         accession: row.accession || "",
//         subpopulation: row.subpopulation || "",
//         country: row.country || "",
//     };
// }

// // Default paginated list (MongoDB)
// app.get("/varieties", async (req, res) => {
//     try {
//         const page = Math.max(1, parseInt(req.query.page) || 1);
//         const limit = Math.min(500, parseInt(req.query.limit) || 100);
//         const skip = (page - 1) * limit;
//         const [results, total] = await Promise.all([
//             Variety.find({}).skip(skip).limit(limit).lean(),
//             Variety.countDocuments(),
//         ]);
//         res.json({ results: results.map(normalizeRow), total, page, limit, totalPages: Math.ceil(total / limit) });
//     } catch (err) {
//         console.error("fetchAllVarieties error:", err.message);
//         res.status(500).json({ message: "Failed to fetch varieties." });
//     }
// });

// // Manticore search
// app.get("/varieties/search", async (req, res) => {
//     const q = (req.query.q || "").trim();
//     const exact = req.query.exact === "true";
//     const start = Date.now();
//     try {
//         let sqlQuery;

//         if (exact && q) {
//             // Clicked a suggestion — exact match using string column (fast, no full-text needed)
//             sqlQuery = `SELECT * FROM ${INDEX_3K} WHERE iris_id_str='${esc(q)}' LIMIT 1`;
//         } else if (q) {
//             const sanitized = q.replace(/::/g, " ").trim();
//             const escaped = esc(sanitized);
//             // min_prefix_len=1 in index means CX* will now match CX10, CX101, etc.
//             sqlQuery = `SELECT * FROM ${INDEX_3K} WHERE MATCH('@keywords ${escaped}*') LIMIT 3000`;
//         } else {
//             sqlQuery = `SELECT * FROM ${INDEX_3K} LIMIT 3000`;
//         }

//         const response = await axios.post(MANTICORE_SQL, sqlQuery, { headers: { "Content-Type": "text/plain" } });
//         const elapsed = Date.now() - start;
//         const results = (response.data[0]?.data || []).map(normalizeRow);
//         console.log(`Manticore search "${q}" (exact=${exact}) -> ${results.length} rows in ${elapsed}ms`);
//         res.json({ results, elapsed_ms: elapsed });
//     } catch (err) {
//         console.error("Variety search error:", err.response?.data || err.message);
//         res.status(500).json({ message: "Variety search failed.", detail: err.response?.data || err.message });
//     }
// });

// // MongoDB regex search (benchmarking)
// app.get("/varieties/mongo-search", async (req, res) => {
//     const q = req.query.q || "";
//     const start = Date.now();
//     try {
//         const filter = q ? { $or: [
//             { name: { $regex: q, $options: "i" } },
//             { accession_name: { $regex: q, $options: "i" } },
//             { iris_id: { $regex: q, $options: "i" } },
//             { keywords: { $regex: q, $options: "i" } },
//         ]} : {};
//         const results = await Variety.find(filter).limit(50).lean();
//         res.json({ results: results.map(normalizeRow), elapsed_ms: Date.now() - start });
//     } catch (err) {
//         res.status(500).json({ message: "MongoDB search failed." });
//     }
// });

// // Suggestions for autocomplete
// app.get("/varieties/suggestions", async (req, res) => {
//     try {
//         const varieties = await Variety.find({}, { name: 1, accession_name: 1, accession: 1, iris_id: 1, _id: 0 }).lean();
//         res.json(varieties.map((v) => ({
//             name: (v.name && v.name !== 'unknown') ? v.name : (v.accession_name || ""),
//             raw_name: v.accession_name || v.name || "",  // full name with :: for suggestions
//             accession: v.accession || "",
//             irisId: v.iris_id || "",
//         })));
//     } catch (err) {
//         res.status(500).json({ message: "Failed to fetch suggestions." });
//     }
// });

// app.get("/varieties/:id", async (req, res) => {
//     try {
//         res.json(await Variety.findById(req.params.id));
//     } catch (err) {
//         res.status(500).json({ message: "Failed to fetch variety." });
//     }
// });

// // 1K1RG endpoints
// // app.get("/varieties-1k1rg/search", async (req, res) => {
// //     const q = req.query.q || "", subpopulation = req.query.subpopulation || "";
// //     const start = Date.now();
// //     try {
// //         const sanitized = q.replace(/::/g, " ").trim();
// //         let sqlQuery = `SELECT * FROM variety_index_1k1rg WHERE MATCH('${esc(sanitized)}*')`;
// //         if (subpopulation) sqlQuery += ` AND facet_subpopulation='${esc(subpopulation)}'`;
// //         sqlQuery += ` LIMIT 50`;
// //         const response = await axios.post(MANTICORE_SQL, sqlQuery, { headers: { "Content-Type": "text/plain" } });
// //         res.json({ results: response.data[0]?.data || [], elapsed_ms: Date.now() - start });
// //     } catch (err) {
// //         console.error("1K1RG Manticore search error:", err.response?.data || err.message);
// //         res.status(500).json({ message: "1K1RG Manticore search failed." });
// //     }
// // });

// // app.get("/varieties-1k1rg/mongo-search", async (req, res) => {
// //     const q = req.query.q || "", subpopulation = req.query.subpopulation || "";
// //     const start = Date.now();
// //     try {
// //         const filter = {};
// //         if (q) filter.$or = [
// //             { name: { $regex: q, $options: "i" } }, { irisId: { $regex: q, $options: "i" } },
// //             { accession: { $regex: q, $options: "i" } }, { country: { $regex: q, $options: "i" } },
// //             { subpopulation: { $regex: q, $options: "i" } },
// //         ];
// //         if (subpopulation) filter.subpopulation = { $regex: `^${subpopulation}$`, $options: "i" };
// //         const results = await Variety1k1rg.find(filter).limit(50).lean();
// //         res.json({ results, elapsed_ms: Date.now() - start });
// //     } catch (err) {
// //         res.status(500).json({ message: "1K1RG MongoDB search failed." });
// //     }
// // });

// // app.get("/varieties-1k1rg", async (req, res) => {
// //     try {
// //         res.json(await Variety1k1rg.find({}).limit(163).lean());
// //     } catch (err) {
// //         res.status(500).json({ message: "Failed to fetch 1K1RG varieties." });
// //     }
// // });

// // app.get("/varieties-1k1rg/atlas-search", async (req, res) => {
// //     const q = req.query.q || "", subpopulation = req.query.subpopulation || "";
// //     const start = Date.now();
// //     try {
// //         const pipeline = [
// //             { $search: { index: "variety-search", text: { query: q, path: ["name","irisId","accession","country","subpopulation"] } } },
// //             { $limit: 50 }
// //         ];
// //         if (subpopulation) pipeline.push({ $match: { subpopulation: { $regex: `^${subpopulation}$`, $options: "i" } } });
// //         res.json({ results: await VarietyAtlas.aggregate(pipeline), elapsed_ms: Date.now() - start });
// //     } catch (err) {
// //         res.status(500).json({ message: "Atlas Search failed." });
// //     }
// // });

// app.post("/varieties", async (req, res) => {
//     try {
//         res.status(201).json(await new Variety(req.body).save());
//     } catch (err) {
//         res.status(500).json({ message: "Failed to create variety." });
//     }
// });

// app.listen(5004, () => console.log("Variety Service running on port 5004"));

import express from "express";
import mongoose from "mongoose";
import dotenv from "dotenv";
import cors from "cors";
import axios from "axios";

dotenv.config();
const app = express();
app.use(express.json());
app.use(cors());

const MANTICORE_SQL = "http://localhost:9308/sql?mode=raw";
const INDEX_3K = "variety_index_3k";

mongoose.connect(process.env.MONGO_URI, {
    tls: true,
    tlsAllowInvalidCertificates: true,
})
    .then(() => console.log(`Variety Service Connected to MongoDB`))
    .catch(err => console.log(err));

const VarietySchema = new mongoose.Schema({
    iris_id: String, name: String, accession: String, accession_name: String,
    country: String, subpopulation: String, source: String, keywords: String,
    facet_country: String, facet_subpopulation: String,
    scent: String, awpr_repro: String, endo: String, spkf_v2: String,
    lsen_v2: String, pth_v2: String, noco_rev: String, ligsh_v2: String,
    grwt100: Number, cult_repro: Number, cudi_repro: Number, cuno_repro: Number,
    fllt: Number, flwd: Number, grlt: Number, grwd: Number, hdg_80head: Number,
    liglt: Number, llt: Number, lwd: Number, plt_post: Number, pno: Number, sdht: Number,
}, { collection: "varieties", strict: false });
const Variety = mongoose.model("Variety", VarietySchema);

const QUANT_FIELDS = [
    'grwt100', 'cult_repro', 'cudi_repro', 'cuno_repro', 'fllt', 'flwd',
    'grlt', 'grwd', 'hdg_80head', 'liglt', 'llt', 'lwd', 'plt_post', 'pno', 'sdht'
];

const CAT_FIELDS = [
    'scent', 'awpr_repro', 'endo', 'spkf_v2', 'lsen_v2', 'pth_v2', 'noco_rev', 'ligsh_v2'
];

function esc(str = "") {
    return String(str).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

function normalizeRow(row) {
    return {
        ...row,
        name: (row.name && row.name !== 'unknown') ? row.name : (row.accession_name || ""),
        irisId: row.irisId || row.iris_id || "",
        accession: row.accession || "",
        subpopulation: row.subpopulation || "",
        country: row.country || "",
    };
}

// Default paginated list (MongoDB) — used only for initial load / no-filter state
app.get("/varieties", async (req, res) => {
    try {
        const page = Math.max(1, parseInt(req.query.page) || 1);
        const limit = Math.min(500, parseInt(req.query.limit) || 100);
        const skip = (page - 1) * limit;
        const [results, total] = await Promise.all([
            Variety.find({}).skip(skip).limit(limit).lean(),
            Variety.countDocuments(),
        ]);
        res.json({ results: results.map(normalizeRow), total, page, limit, totalPages: Math.ceil(total / limit) });
    } catch (err) {
        console.error("fetchAllVarieties error:", err.message);
        res.status(500).json({ message: "Failed to fetch varieties." });
    }
});

// Manticore search — handles all filters
app.get("/varieties/search", async (req, res) => {
    const q = (req.query.q || "").trim();
    const exact = req.query.exact === "true";
    const designation = (req.query.designation || "").trim();
    const accession = (req.query.accession || "").trim();
    const assayId = (req.query.assayId || "").trim();
    const subpopulation = (req.query.subpopulation || "").trim();
    const country = (req.query.country || "").trim();
    const start = Date.now();

    try {
        let whereClauses = [];
        let matchClause = "";

        if (exact && (q || assayId)) {
            // Exact iris_id lookup from assay ID autocomplete select
            whereClauses.push(`iris_id_str='${esc(q || assayId)}'`);
        } else {
            // Field-scoped text searches — each targets only its own field
            if (designation) {
                const sanitized = designation.replace(/::/g, " ").trim();
                matchClause = `MATCH('@name ${esc(sanitized)}* | @accession_name ${esc(sanitized)}*')`;
            } else if (accession) {
                matchClause = `MATCH('@accession ${esc(accession)}*')`;
            } else if (assayId) {
                matchClause = `MATCH('@iris_id ${esc(assayId)}*')`;
            } else if (q) {
                // legacy fallback (handleExactSelect non-exact path)
                const sanitized = q.replace(/::/g, " ").trim();
                matchClause = `MATCH('@keywords ${esc(sanitized)}*')`;
            }
        }

        if (subpopulation) whereClauses.push(`facet_subpopulation='${esc(subpopulation)}'`);
        if (country) whereClauses.push(`facet_country='${esc(country)}'`);

        for (const field of QUANT_FIELDS) {
            const min = req.query[`${field}_min`];
            const max = req.query[`${field}_max`];
            if (min !== undefined && min !== '') whereClauses.push(`${field}>=${parseFloat(min)}`);
            if (max !== undefined && max !== '') whereClauses.push(`${field}<=${parseFloat(max)}`);
        }

        for (const field of CAT_FIELDS) {
            const val = req.query[field];
            if (val) whereClauses.push(`${field}='${esc(val)}'`);
        }

        const allClauses = [matchClause, ...whereClauses].filter(Boolean).join(" AND ");
        const sqlQuery = `SELECT * FROM ${INDEX_3K}${allClauses ? ` WHERE ${allClauses}` : ''} LIMIT 5000 OPTION max_matches=5000`;

        const response = await axios.post(MANTICORE_SQL, sqlQuery, { headers: { "Content-Type": "text/plain" } });
        const elapsed = Date.now() - start;
        const results = (response.data[0]?.data || []).map(normalizeRow);

        console.log(`Manticore search designation="${designation}" accession="${accession}" assayId="${assayId}" subpop="${subpopulation}" country="${country}" -> ${results.length} rows in ${elapsed}ms`);
        console.log(`SQL: ${sqlQuery}`);

        res.json({ results, total: results.length, elapsed_ms: elapsed });
    } catch (err) {
        console.error("Variety search error:", err.response?.data || err.message);
        res.status(500).json({ message: "Variety search failed.", detail: err.response?.data || err.message });
    }
});

// MongoDB regex search (benchmarking only)
// app.get("/varieties/mongo-search", async (req, res) => {
//     const q = req.query.q || "";
//     const start = Date.now();
//     try {
//         const filter = q ? { $or: [
//             { name: { $regex: q, $options: "i" } },
//             { accession_name: { $regex: q, $options: "i" } },
//             { iris_id: { $regex: q, $options: "i" } },
//             { keywords: { $regex: q, $options: "i" } },
//         ]} : {};
//         const results = await Variety.find(filter).limit(50).lean();
//         res.json({ results: results.map(normalizeRow), elapsed_ms: Date.now() - start });
//     } catch (err) {
//         res.status(500).json({ message: "MongoDB search failed." });
//     }
// });

// MongoDB regex search + facet filters (benchmarking)
app.get("/varieties/mongo-search", async (req, res) => {
    const q           = req.query.q || "";
    const country     = (req.query.country || "").trim();
    const subpop      = (req.query.subpopulation || "").trim();
    const start       = Date.now();
    try {
        const filter = {};

        // text search across key fields (same as before)
        if (q) {
            filter.$or = [
                { name:           { $regex: q, $options: "i" } },
                { accession_name: { $regex: q, $options: "i" } },
                { iris_id:        { $regex: q, $options: "i" } },
                { keywords:       { $regex: q, $options: "i" } },
            ];
        }

        // exact facet filters (new)
        if (country) filter.facet_country       = country;
        if (subpop)  filter.facet_subpopulation = subpop;

        // numeric range filters (new)
        for (const field of QUANT_FIELDS) {
            const min = req.query[`${field}_min`];
            const max = req.query[`${field}_max`];
            if (min !== undefined && min !== '') {
                filter[field] = filter[field] || {};
                filter[field].$gte = parseFloat(min);
            }
            if (max !== undefined && max !== '') {
                filter[field] = filter[field] || {};
                filter[field].$lte = parseFloat(max);
            }
        }

        // categorical filters (new)
        for (const field of CAT_FIELDS) {
            const val = req.query[field];
            if (val) filter[field] = val;
        }

        const results = await Variety.find(filter).limit(3000).lean();
        res.json({
            results: results.map(normalizeRow),
            total: results.length,
            elapsed_ms: Date.now() - start
        });
    } catch (err) {
        console.error("MongoDB search failed:", err.message);
        res.status(500).json({ message: "MongoDB search failed." });
    }
});

// Suggestions for autocomplete
app.get("/varieties/suggestions", async (req, res) => {
    try {
        const varieties = await Variety.find({}, { name: 1, accession_name: 1, accession: 1, iris_id: 1, _id: 0 }).lean();
        res.json(varieties.map((v) => ({
            name: (v.name && v.name !== 'unknown') ? v.name : (v.accession_name || ""),
            raw_name: v.accession_name || v.name || "",
            accession: v.accession || "",
            irisId: v.iris_id || "",
        })));
    } catch (err) {
        res.status(500).json({ message: "Failed to fetch suggestions." });
    }
});

// Atlas Search (benchmarking)
const dbAtlas = mongoose.createConnection(process.env.ATLAS_URI || process.env.MONGO_URI);
const VarietyAtlas = dbAtlas.model("VarietyAtlas", VarietySchema);

app.get("/varieties/atlas-search", async (req, res) => {
    const q = req.query.q || "";
    const start = Date.now();
    try {
        const pipeline = [
            {
                $search: {
                    index: "snpmern-3k",
                    autocomplete: {
                        query: q,
                        path: "keywords",   // must be mapped as autocomplete type in your index
                        tokenOrder: "any"
                    }
                }
            },
            { $limit: 3000 }
        ];
        const results = await VarietyAtlas.aggregate(pipeline);
        res.json({ results: results.map(normalizeRow), total: results.length, elapsed_ms: Date.now() - start });
    } catch (err) {
        console.error("Atlas Search error:", err.message);
        res.status(500).json({ message: "Failed to fetch variety.", detail: err.message });
    }
});

app.get("/varieties/:id", async (req, res) => {
    try {
        res.json(await Variety.findById(req.params.id));
    } catch (err) {
        res.status(500).json({ message: "Failed to fetch variety." });
    }
});

app.post("/varieties", async (req, res) => {
    try {
        res.status(201).json(await new Variety(req.body).save());
    } catch (err) {
        res.status(500).json({ message: "Failed to create variety." });
    }
});

app.listen(5004, () => console.log("Variety Service running on port 5004"));