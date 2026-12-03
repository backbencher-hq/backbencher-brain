#!/usr/bin/env python3
"""Cross-language measurement harness for the bb (backbencher-brain) proving ground.

READ-ONLY. Opens each brain.db with ?mode=ro. Reproduces bb's own language-family
predicate (src/ast/cross-language-evidence.ts lines 708-709) so the counts here
are the same population the product's own phase is supposed to mark.

Usage: python3 analyze.py <label> <brain.db> [--edges N] [--json out.json]
"""
import json
import sqlite3
import sys

# bb's own family normalisation, copied verbatim from
# src/ast/cross-language-evidence.ts:708-709. tsx/mts/cts fold to typescript,
# jsx/mjs/cjs fold to javascript; everything else is lowercased as-is.
FAM = ("CASE lower({a}.language) WHEN 'tsx' THEN 'typescript' WHEN 'jsx' THEN 'javascript' "
       "WHEN 'mts' THEN 'typescript' WHEN 'cts' THEN 'typescript' WHEN 'mjs' THEN 'javascript' "
       "WHEN 'cjs' THEN 'javascript' ELSE lower({a}.language) END")
SF, TF = FAM.format(a="sf"), FAM.format(a="tf")

JOIN = """FROM brain_relationship r
  JOIN brain_symbol ss ON ss.id = r.source_symbol_id
  JOIN brain_file  sf ON sf.id = ss.file_id
  JOIN brain_symbol ts ON ts.id = r.target_symbol_id
  JOIN brain_file  tf ON tf.id = ts.file_id
 WHERE r.project_id = ?"""

XL = f"{SF} <> {TF}"


def run(db, label, edge_n=40):
    c = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
    q = lambda s, *p: list(c.execute(s, p))
    one = lambda s, *p: q(s, *p)[0][0]
    pid = one("SELECT project_id FROM brain_file LIMIT 1")
    out = {"label": label, "db": db, "project_id": pid, "counts": {}, "languages": {},
           "edges_by_type": {}, "xl_by_pair": [], "xl_by_pair_type": [], "flags": {},
           "imports_by_lang": {}, "unresolved": 0, "notes": []}

    for t in ("brain_file", "brain_symbol", "brain_relationship", "brain_import"):
        out["counts"][t] = one(f"SELECT COUNT(*) FROM {t} WHERE project_id = ?", pid)

    for lang, n in q("SELECT COALESCE(language,'(null)'), COUNT(*) FROM brain_file "
                     "WHERE project_id = ? GROUP BY 1 ORDER BY 2 DESC", pid):
        out["languages"][lang] = n

    for rt, n, res in q("SELECT relationship_type, COUNT(*), "
                        "SUM(CASE WHEN target_symbol_id IS NOT NULL THEN 1 ELSE 0 END) "
                        "FROM brain_relationship WHERE project_id = ? GROUP BY 1 ORDER BY 2 DESC", pid):
        out["edges_by_type"][rt] = {"total": n, "resolved": res, "unresolved": n - res}

    out["unresolved"] = one("SELECT COUNT(*) FROM brain_relationship "
                            "WHERE project_id = ? AND target_symbol_id IS NULL", pid)

    # THE HEADLINE: the population bb's own phase is supposed to mark.
    out["xl_population"] = one(f"SELECT COUNT(*) {JOIN} AND {XL}", pid)
    out["resolved_total"] = one(f"SELECT COUNT(*) {JOIN}", pid)

    for s, t, n in q(f"SELECT {SF} s, {TF} t, COUNT(*) n {JOIN} AND {XL} "
                     f"GROUP BY 1,2 ORDER BY 3 DESC LIMIT 60", pid):
        out["xl_by_pair"].append({"source": s, "target": t, "n": n})

    for s, t, rt, n in q(f"SELECT {SF} s, {TF} t, r.relationship_type, COUNT(*) n "
                         f"{JOIN} AND {XL} GROUP BY 1,2,3 ORDER BY 4 DESC LIMIT 60", pid):
        out["xl_by_pair_type"].append({"source": s, "target": t, "type": rt, "n": n})

    for m, n in q("SELECT COALESCE(bridge_mechanism,'(none)'), COUNT(*) "
                  "FROM brain_relationship WHERE project_id = ? AND is_cross_language = 1 "
                  "GROUP BY 1 ORDER BY 2 DESC", pid):
        out["flags"][m] = n
    out["flagged_total"] = one("SELECT COUNT(*) FROM brain_relationship "
                               "WHERE project_id = ? AND is_cross_language = 1", pid)
    # The invariant the module claims: never 1 without a mechanism.
    out["flagged_no_mechanism"] = one(
        "SELECT COUNT(*) FROM brain_relationship WHERE project_id = ? "
        "AND is_cross_language = 1 AND (bridge_mechanism IS NULL OR bridge_mechanism = '')", pid)
    out["mechanism_without_flag"] = one(
        "SELECT COUNT(*) FROM brain_relationship WHERE project_id = ? "
        "AND is_cross_language = 0 AND bridge_mechanism IS NOT NULL", pid)

    for lang, n in q("SELECT COALESCE(f.language,'(null)'), COUNT(*) FROM brain_import i "
                     "JOIN brain_file f ON f.id = i.file_id WHERE i.project_id = ? "
                     "GROUP BY 1 ORDER BY 2 DESC LIMIT 40", pid):
        out["imports_by_lang"][lang] = n
    out["imports_with_path"] = one(
        "SELECT COUNT(*) FROM brain_import WHERE project_id = ? "
        "AND import_path IS NOT NULL AND import_path <> ''", pid)

    # Edge samples for hand-checking, with both endpoint files + lines.
    out["edges"] = []
    for row in q(f"""SELECT r.id, r.relationship_type, r.confidence, r.line_number,
                            r.is_cross_language, r.bridge_mechanism,
                            {SF} sl, {TF} tl,
                            sf.relative_path, ss.name, ss.line_start, ss.line_end,
                            tf.relative_path, ts.name, ts.line_start, ts.line_end
                     {JOIN} AND {XL}
                     ORDER BY r.relationship_type, r.id LIMIT ?""", pid, edge_n):
        out["edges"].append(dict(zip(
            ("rel_id", "type", "confidence", "rel_line", "is_xl", "bridge",
             "src_lang", "tgt_lang", "src_path", "src_name", "src_line_start", "src_line_end",
             "tgt_path", "tgt_name", "tgt_line_start", "tgt_line_end"), row)))
    return out


if __name__ == "__main__":
    label, db = sys.argv[1], sys.argv[2]
    n = 40
    if "--edges" in sys.argv:
        n = int(sys.argv[sys.argv.index("--edges") + 1])
    res = run(db, label, n)
    if "--json" in sys.argv:
        with open(sys.argv[sys.argv.index("--json") + 1], "w") as f:
            json.dump(res, f, indent=2)

    print(f"=== {label} ===")
    print("counts:", res["counts"])
    print("languages:", res["languages"])
    print(f"\nresolved edges: {res['resolved_total']} / "
          f"{res['counts']['brain_relationship']} (unresolved {res['unresolved']})")
    print(f"CROSS-LANGUAGE POPULATION (endpoints in different families): {res['xl_population']}")
    print(f"flagged is_cross_language=1: {res['flagged_total']}  by mechanism: {res['flags']}")
    print(f"  flagged-but-no-mechanism: {res['flagged_no_mechanism']}  "
          f"mechanism-but-not-flagged: {res['mechanism_without_flag']}")
    print("\nby relationship_type:", json.dumps(res["edges_by_type"]))
    print("\ncross-language by (src -> tgt):")
    for p in res["xl_by_pair"]:
        print(f"  {p['source']} -> {p['target']}: {p['n']}")
    print("\ncross-language by (src -> tgt, type):")
    for p in res["xl_by_pair_type"]:
        print(f"  {p['source']} -> {p['target']} [{p['type']}]: {p['n']}")
    print("\nimports by language:", res["imports_by_lang"])
    print(f"imports with a resolved import_path: {res['imports_with_path']}")
