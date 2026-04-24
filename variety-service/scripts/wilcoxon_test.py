"""
wilcoxon_test.py
----------------
Runs Wilcoxon signed-rank tests comparing Manticore vs MongoDB
and Manticore vs Atlas Search latency for each query.

Requires: pip install scipy
Run: python wilcoxon_test.py
Output: wilcoxon_results.json
"""

import json
from scipy import stats

with open("../latency_results.json", "r") as f:
    data = json.load(f)

results = []

for query in data:
    qid   = query["id"]
    qtype = query["type"]
    label = query["label"]
    m_raw = query["manticore"]["raw_ms"]

    row = {
        "id": qid,
        "type": qtype,
        "label": label,
        "manticore_avg_ms": query["manticore"]["avg_ms"],
    }

    # Manticore vs MongoDB
    if query["mongo"] is not None:
        mg_raw = query["mongo"]["raw_ms"]
        stat, p = stats.wilcoxon(m_raw, mg_raw)
        row["vs_mongodb"] = {
            "mongo_avg_ms": query["mongo"]["avg_ms"],
            "statistic": round(float(stat), 4),
            "p_value": round(float(p), 6),
            "significant": bool(p < 0.05),
            "faster_by_x": round(query["mongo"]["avg_ms"] / query["manticore"]["avg_ms"], 2),
        }

    # Manticore vs Atlas
    if query["atlas"] is not None:
        at_raw = query["atlas"]["raw_ms"]
        stat, p = stats.wilcoxon(m_raw, at_raw)
        row["vs_atlas"] = {
            "atlas_avg_ms": query["atlas"]["avg_ms"],
            "statistic": round(float(stat), 4),
            "p_value": round(float(p), 6),
            "significant": bool(p < 0.05),
            "faster_by_x": round(query["atlas"]["avg_ms"] / query["manticore"]["avg_ms"], 2),
        }

    results.append(row)

# Print summary table — Manticore vs MongoDB
print(f"\n{'ID':<5} {'Type':<12} {'M avg':>8} {'MG avg':>8} {'p (M vs MG)':>13} {'Sig':>5} {'Faster':>8}")
print("-" * 70)
for r in results:
    m_avg = r["manticore_avg_ms"]
    mg = r.get("vs_mongodb")
    if mg:
        sig = "YES" if mg["significant"] else "NO"
        print(f"{r['id']:<5} {r['type']:<12} {m_avg:>8} {mg['mongo_avg_ms']:>8} {mg['p_value']:>13} {sig:>5} {mg['faster_by_x']:>7}x")
    else:
        print(f"{r['id']:<5} {r['type']:<12} {m_avg:>8} {'N/A':>8} {'N/A':>13} {'N/A':>5} {'N/A':>8}")

# Print summary table — Manticore vs Atlas
print(f"\n{'ID':<5} {'Type':<12} {'M avg':>8} {'AT avg':>8} {'p (M vs AT)':>13} {'Sig':>5} {'Faster':>8}")
print("-" * 70)
for r in results:
    m_avg = r["manticore_avg_ms"]
    at = r.get("vs_atlas")
    if at:
        sig = "YES" if at["significant"] else "NO"
        print(f"{r['id']:<5} {r['type']:<12} {m_avg:>8} {at['atlas_avg_ms']:>8} {at['p_value']:>13} {sig:>5} {at['faster_by_x']:>7}x")
    else:
        print(f"{r['id']:<5} {r['type']:<12} {m_avg:>8} {'N/A':>8} {'N/A':>13} {'N/A':>5} {'N/A':>8}")

# Save
with open("wilcoxon_results.json", "w") as f:
    json.dump(results, f, indent=2)

print("\nSaved → wilcoxon_results.json")