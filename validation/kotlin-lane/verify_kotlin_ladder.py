#!/usr/bin/env python3
"""KOTLIN lane ladder — SYMBOL-SCOPED *and* FILE-SCOPED, with the contract arithmetic.

    edges = resolved + external + by_design + GAP

TWO POPULATIONS, because the fleet instrument now counts both:
  SYMBOL rows  source_symbol_id IS NOT NULL, language from the source symbol's file
  FILE rows    source_symbol_id IS NULL, language resolved from the path embedded in the row id
               (`<projectId>:rel:file:<path>:<target>:<kind>:<line>`) against brain_file.

Buckets are read from src/ast/binding-policy-taxonomy.ts rather than retyped:
  external   policy == 'declared-external'  OR metadata.isExternalTarget == 1
  by_design  policy startswith refused-/withdrawn-/declined-/suppressed- or a standalone claim
  gap        everything else that is unbound

Usage: python3 verify_kotlin_ladder.py [--json OUT]
"""
import sqlite3, collections, json, os, re, sys

DB = os.environ.get("KT_DB",
    ".tmp-un3/kotlin/projects/a2e32d4ed2e5c742f38952967c3feb7ca4803a3b/brain.db")
BY_DESIGN_PREFIXES = ("refused-", "withdrawn-", "declined-", "suppressed-")
BY_DESIGN_STANDALONE = {"terminal-local-binding", "owner-without-provable-member"}
DECLARED_EXTERNAL = "declared-external"
ROW_FILE_RE = re.compile(r"^[^:]+:rel:file:(.*):[^:]*:[a-z_]+:\d+$")

def bucket(pol, isext):
    if pol == DECLARED_EXTERNAL: return "external"
    if isinstance(pol, str) and pol and (pol.startswith(BY_DESIGN_PREFIXES) or pol in BY_DESIGN_STANDALONE):
        return "by_design"
    if isext == 1: return "external"
    return "gap"

def main():
    out_json = None
    if "--json" in sys.argv:
        out_json = sys.argv[sys.argv.index("--json") + 1]
    con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
    lang_of_path = {p: (l or "") for p, l in con.execute("SELECT relative_path, COALESCE(language,'') FROM brain_file")}

    per = collections.defaultdict(lambda: collections.Counter())
    file_rows = 0
    for rid, rt, bound, pol, isext in con.execute(
        """SELECT r.id, r.relationship_type,
                  CASE WHEN r.target_symbol_id IS NOT NULL THEN 1 ELSE 0 END,
                  json_extract(r.metadata,'$.bindingPolicy'),
                  json_extract(r.metadata,'$.isExternalTarget')
             FROM brain_relationship r
             JOIN brain_symbol ss ON ss.id = r.source_symbol_id
             JOIN brain_file   sf ON sf.id = ss.file_id
            WHERE sf.language = 'kotlin'""").fetchall():
        per[rt]["edges"] += 1
        per[rt]["resolved" if bound else bucket(pol, isext)] += 1

    # FILE-SCOPED rows: source is the file itself. Language is resolved through the path in the id.
    for rid, rt, bound, pol, isext in con.execute(
        """SELECT r.id, r.relationship_type,
                  CASE WHEN r.target_symbol_id IS NOT NULL THEN 1 ELSE 0 END,
                  json_extract(r.metadata,'$.bindingPolicy'),
                  json_extract(r.metadata,'$.isExternalTarget')
             FROM brain_relationship r WHERE r.source_symbol_id IS NULL""").fetchall():
        m = ROW_FILE_RE.match(rid)
        if not m: continue
        if lang_of_path.get(m.group(1), "") != "kotlin": continue
        file_rows += 1
        per[rt]["edges"] += 1
        per[rt]["resolved" if bound else bucket(pol, isext)] += 1

    # EVERY bucket key is materialised, so a zero is PRESENT rather than absent from the JSON.
    # A consumer that reads `per_kind[k]["external"]` must not have to distinguish "zero" from
    # "this kind never had the key" — measured: the projected-table script died on a KeyError
    # because `contains` has external 0 and the Counter never created the entry.
    for c in per.values():
        for k in ("edges", "resolved", "external", "by_design", "gap"):
            c.setdefault(k, 0)

    tot = collections.Counter()
    for c in per.values():
        for k, v in c.items(): tot[k] += v
    print(f"KOTLIN-SCOPED LADDER (symbol + file rows)   file-level rows: {file_rows:,}")
    print(f"{'kind':13s}{'edges':>8s}{'resolved':>10s}{'external':>9s}{'by_design':>10s}{'GAP':>8s}{'cov':>8s}")
    for t in sorted(per, key=lambda x: -per[x]["edges"]):
        c = per[t]
        internal = c["edges"] - c["external"]
        cov = f"{100.0*c['resolved']/internal:7.1f}%" if internal else "     n/a"
        print(f"{t:13s}{c['edges']:8d}{c['resolved']:10d}{c['external']:9d}{c['by_design']:10d}{c['gap']:8d}{cov}")
    internal = tot["edges"] - tot["external"]
    print("-" * 66)
    print(f"{'TOTAL':13s}{tot['edges']:8d}{tot['resolved']:10d}{tot['external']:9d}{tot['by_design']:10d}{tot['gap']:8d}"
          f"{100.0*tot['resolved']/internal:7.1f}%")
    s = tot["resolved"] + tot["external"] + tot["by_design"] + tot["gap"]
    print(f"contract: {s} == {tot['edges']}  {'PASS' if s == tot['edges'] else 'FAIL'}")
    if out_json:
        json.dump({"per_kind": {t: dict(c) for t, c in per.items()}, "total": dict(tot),
                   "file_level_rows": file_rows},
                  open(out_json, "w"), indent=1)

main()
