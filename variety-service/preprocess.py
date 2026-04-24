"""
preprocess_3k.py
Preprocesses the 3K rice accession CSVs into accessions.json,
with schema aligned to the 1K1RG variety index and trait data
joined from the Excel phenotype dataset.

Input files:
  - Table 1_2466_rice_accessions.csv   (IRRI accessions)
  - Table 2_534_rice_accessions.csv    (CAAS accessions)
  - 163_accs_ph_origin_3krg-withTraits.xlsx  (phenotype data)

Output:
  - accessions.json  (JSON Lines, one record per line)

Schema produced (matches variety_index_unified):
  iris_id, name, accession, accession_name,
  country, subpopulation, source,
  keywords, facet_country, facet_subpopulation,
  + 15 quantitative trait fields (float | None)
  + 8  categorical trait fields  (str  | None)

Trait coverage:
  - 2,267 of 3,000 records will have trait values (IRIS 313-xxxx in Excel)
  - 534 CAAS records (CX.../B... IDs) have no trait data — fields are None
  - ~199 IRIS 313-xxxx absent from the Excel — fields are None

Usage:
  pip install pandas openpyxl
  python preprocess_3k.py
  python preprocess_3k.py --excel /path/to/163_accs_ph_origin_3krg-withTraits.xlsx
"""

import argparse
import re
import json
import pandas as pd
from openpyxl import load_workbook
from pathlib import Path

# ─── CLI args ─────────────────────────────────────────────────────────────────

parser = argparse.ArgumentParser()
parser.add_argument("--excel", default="163_accs_ph_origin_3krg-withTraits.xlsx",
                    help="Path to the traits Excel file")
parser.add_argument("--csv1",  default="Table 1_2466_rice_accessions.csv")
parser.add_argument("--csv2",  default="Table 2_534_rice_accessions.csv")
parser.add_argument("--out",   default="accessions.json")
args = parser.parse_args()

# ─── Trait definitions (must match reindex scripts) ───────────────────────────

QUANT_TRAITS = [
    ("GRWT100",    "grwt100"),
    ("CULT_REPRO", "cult_repro"),
    ("CUDI_REPRO", "cudi_repro"),
    ("CUNO_REPRO", "cuno_repro"),
    ("FLLT",       "fllt"),
    ("FLWD",       "flwd"),
    ("GRLT",       "grlt"),
    ("GRWD",       "grwd"),
    ("HDG_80HEAD", "hdg_80head"),
    ("LIGLT",      "liglt"),
    ("LLT",        "llt"),
    ("LWD",        "lwd"),
    ("PLT_POST",   "plt_post"),
    ("PNO",        "pno"),
    ("SDHT",       "sdht"),
]

CAT_TRAITS = [
    ("SCENT",      "scent"),
    ("AWPR_REPRO", "awpr_repro"),
    ("ENDO",       "endo"),
    ("SPKF_V2",    "spkf_v2"),
    ("LSEN_V2",    "lsen_v2"),
    ("PTH_V2",     "pth_v2"),
    ("NOCO_REV",   "noco_rev"),
    ("LIGSH_V2",   "ligsh_v2"),
]

ALL_TRAIT_FIELDS = [f for _, f in QUANT_TRAITS] + [f for _, f in CAT_TRAITS]

# ─── Load trait map from Excel ────────────────────────────────────────────────

def load_trait_map(excel_path: str) -> dict:
    """
    Returns dict: iris_id (normalized, space-separated) → {field: value}
    Covers all 2,267 accessions in the 'variety X trait' sheet.
    """
    print(f"Loading trait data from: {excel_path}")
    wb = load_workbook(excel_path, read_only=True)
    ws = wb["variety X trait"]
    rows = list(ws.iter_rows(values_only=True))
    headers = [str(h).strip().upper() if h else None for h in rows[0]]

    iris_col = headers.index("IRIS_UNIQUE_ID")

    trait_map = {}
    for row in rows[1:]:
        iris_raw = row[iris_col]
        if not iris_raw:
            continue
        # Normalize: "IRIS 313-8383" stays as-is (trait sheet already uses spaces)
        iris_key = str(iris_raw).strip()

        record = {}
        for excel_col, field in QUANT_TRAITS:
            idx = headers.index(excel_col) if excel_col in headers else None
            val = row[idx] if idx is not None else None
            try:
                record[field] = float(val) if val is not None else None
            except (ValueError, TypeError):
                record[field] = None

        for excel_col, field in CAT_TRAITS:
            idx = headers.index(excel_col) if excel_col in headers else None
            val = row[idx] if idx is not None else None
            record[field] = str(val).strip() if val is not None else None

        trait_map[iris_key] = record

    print(f"  → Trait data loaded for {len(trait_map):,} accessions.")
    return trait_map

def load_caas_name_map(num, excel_path: str) -> dict:
    """
    Returns dict: normalized iris_id -> cleaned Genetic_Stock_varname
    Loaded from the 'sraID-3kRG' sheet.
    """
    print(f"Loading CAAS name map from sheet 'sraID-3kRG' in: {excel_path}")
    wb = load_workbook(excel_path, read_only=True)
    ws = wb["sraID-3kRG"]
    rows = list(ws.iter_rows(values_only=True))
    headers = [str(h).strip().upper() if h else None for h in rows[0]]

    iris_col = headers.index("3K_DNA_IRIS_UNIQUE_ID")
    gsv_col = headers.index("GENETIC_STOCK_VARNAME")

    name_map = {}
    for row in rows[1:]:
        iris_raw = row[iris_col]
        if not iris_raw:
            continue

        iris_key = str(iris_raw).strip()
        genetic_stock_varname = row[gsv_col]

        if genetic_stock_varname is None or str(genetic_stock_varname).strip() == "":
            continue
        
        if num == 1:
            name_map[iris_key] = clean_name(genetic_stock_varname)
        elif num == 2:
            name_map[iris_key] = clean_designation(genetic_stock_varname)
            

    print(f"  → CAAS name map loaded for {len(name_map):,} accessions.")
    return name_map

# ─── Clean helpers ────────────────────────────────────────────────────────────

def clean_cols(df: pd.DataFrame) -> pd.DataFrame:
    df.columns = (
        df.columns
        .str.strip()
        .str.replace("\xa0", "", regex=False)
        .str.lower()
        .str.replace(" ", "_", regex=False)
    )
    return df

def clean_name(x) -> str:
    """Keep full designation including :: part, lowercase, normalize spaces."""
    if pd.isna(x):
        return ""
    return str(x).strip().upper().replace("  ", " ")

def clean_designation(x) -> str:
    """Keep full designation including :: part, lowercase, normalize spaces."""
    if pd.isna(x):
        return ""
    return str(x).strip().lower().replace("  ", " ")

def clean_accession(x) -> str:
    """Preserve accession number as-is, just strip whitespace."""
    if pd.isna(x) or str(x).strip() == "":
        return ""
    return str(x).strip()

def title_case(x) -> str:
    """'philippines' → 'Philippines', 'korea, republic of' → 'Korea, Republic Of'"""
    if pd.isna(x) or not str(x).strip():
        return ""
    return str(x).strip().title()

def normalize_iris(x) -> str:
    """Normalize IRIS ID to space-separated format for trait lookup."""
    if pd.isna(x) or not str(x).strip():
        return ""
    return str(x).strip().replace("_", " ")

# ─── Load and clean CSVs ──────────────────────────────────────────────────────

print(f"Reading {args.csv1} ...")
df1 = clean_cols(pd.read_csv(args.csv1))
print(f"  Columns: {df1.columns.tolist()}")

print(f"Reading {args.csv2} ...")
df2 = clean_cols(pd.read_csv(args.csv2))
print(f"  Columns: {df2.columns.tolist()}")

# ── DF1: IRRI 2466 accessions ─────────────────────────────────────────────────
# gs_iris_varname = "SUWEON 311::IRGC 61890-1"
#   accession_name → strip ::part   → "suweon 311"
#   name           → keep full form → "suweon 311::irgc 61890-1"  (for full-text)
# source_accno       = IRGC accession number  e.g. "IRGC 61890"
# country_origin_(iso_standard) = ISO country name

df1_clean = pd.DataFrame({
    "iris_id":        df1["3k_dna_iris_unique_id"].apply(normalize_iris),
    "name":           df1["gs_iris_varname"].apply(clean_name),
    "accession":      df1["source_accno"].apply(clean_accession),
    "accession_name": df1["gs_iris_varname"].apply(clean_designation),
    "country":        df1["country_origin_(iso_standard)"].apply(title_case),
    "subpopulation":  df1["type"].apply(lambda x: str(x).lower().strip() if not pd.isna(x) else ""),
    "source":         "3k",
})

# ── DF2: CAAS 534 accessions ──────────────────────────────────────────────────
# dna_varname_source    = primary (Chinese) name      → accession_name
# dna_othername_source  = alternate name              → name (designation)
# genetic_stock_accno   = genebank accession (I1A...) → accession
# country_of_origin     = country
# variety_group         = subpopulation

caas_name_map = load_caas_name_map(1, args.excel)
caas_accession_map = load_caas_name_map(2, args.excel)

df2_clean = pd.DataFrame({
    "iris_id":        df2["dna_unique_id"].apply(normalize_iris),
    "accession":      df2["genetic_stock_accno"].apply(clean_accession),
    "country":        df2["country_of_origin"].apply(title_case),
    "subpopulation":  df2["variety_group"].apply(lambda x: str(x).lower().strip() if not pd.isna(x) else ""),
    "source":         "3k",
})

# Use Genetic_Stock_varname from Excel sheet 'sraID-3kRG' for both fields
df2_clean["name"] = df2_clean["iris_id"].map(caas_name_map).fillna("")
df2_clean["accession_name"] = df2_clean["iris_id"].map(caas_name_map).fillna("")

# ── Combine ───────────────────────────────────────────────────────────────────

metadata = pd.concat([df1_clean, df2_clean], ignore_index=True)
print(f"\nCombined: {len(metadata):,} total records ({len(df1_clean):,} IRRI + {len(df2_clean):,} CAAS)")

# ─── Join trait data ──────────────────────────────────────────────────────────

trait_map = load_trait_map(args.excel)

matched   = 0
unmatched = 0

def attach_traits(iris_id: str) -> dict:
    global matched, unmatched
    traits = trait_map.get(iris_id)
    if traits:
        matched += 1
        return traits
    else:
        unmatched += 1
        return {f: None for f in ALL_TRAIT_FIELDS}

trait_records = metadata["iris_id"].apply(attach_traits)
trait_df = pd.DataFrame(trait_records.tolist(), index=metadata.index)
metadata = pd.concat([metadata, trait_df], axis=1)

print(f"  Trait matches:   {matched:,}/{len(metadata):,}")
print(f"  Trait misses:    {unmatched:,}  (CX/B IDs and absent IRIS IDs → NULL traits)")

# ─── Facet and keyword fields ─────────────────────────────────────────────────

metadata["facet_country"]       = metadata["country"]
metadata["facet_subpopulation"] = metadata["subpopulation"]

# Keywords: all searchable text concatenated for full-text index
cat_trait_cols = [f for _, f in CAT_TRAITS]
cat_trait_text = metadata[cat_trait_cols].apply(
    lambda row: " ".join(str(v) for v in row if v is not None),
    axis=1
)

metadata["keywords"] = (
    metadata["accession_name"].fillna("") + " " +
    metadata["name"].fillna("") + " " +
    metadata["accession"].fillna("") + " " +
    metadata["country"].fillna("") + " " +
    metadata["subpopulation"].fillna("") + " " +
    metadata["iris_id"].fillna("") + " " +
    cat_trait_text
).str.strip()

# ─── Export ───────────────────────────────────────────────────────────────────

# Column order matches unified index schema
col_order = [
    "iris_id", "name", "accession", "accession_name",
    "country", "subpopulation", "source",
    "keywords", "facet_country", "facet_subpopulation",
] + [f for _, f in CAT_TRAITS] + [f for _, f in QUANT_TRAITS]

metadata = metadata[col_order]

metadata.to_json(args.out, orient="records", lines=True)
print(f"\n✓ Exported {len(metadata):,} records to {args.out}")
print("\nSample record (first IRRI):")
print(json.dumps(json.loads(metadata.iloc[0].to_json()), indent=2))
print("\nSample record (first CAAS):")
print(json.dumps(json.loads(metadata.iloc[len(df1_clean)].to_json()), indent=2))