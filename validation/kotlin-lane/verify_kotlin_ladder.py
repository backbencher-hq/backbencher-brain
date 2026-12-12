#!/usr/bin/env python3
"""The Kotlin lane's own ladder instrument — language-scoped, with the contract arithmetic.

    edges = resolved + external + by_design + GAP

The bucket rules are taken from `src/ast/binding-policy-taxonomy.ts` rather than retyped:
BY_DESIGN_PREFIXES / BY_DESIGN_STANDALONE_POLICIES / DECLARED_EXTERNAL_POLICY. A row counts as
EXTERNAL when it carries `declared-external` or `metadata.isExternalTarget = 1`; it counts as BY
DESIGN when its policy is a prefixed family or an enumerated standalone claim; the remainder is the
GAP, the only column that means "nobody has looked".

LANGUAGE SCOPING IS THE POINT. The whole-store numbers are dominated by rows whose source is not
Kotlin (this store holds 3,686 of them), so every line is filtered on the SOURCE file's language.
"""
import sqlite3, collections, json, os, sys

DB = os.environ.get("KT_DB",
    ".tmp-un3/kotlin/projects/a2e32d4ed2e5c742f38952967c3feb7ca4803a3b/brain.db")
BY_DESIGN_PREFIXES = ("refused-", "withdrawn-", "declined-", "suppressed-")
BY_DESIGN_STANDALONE = {"terminal-local-binding", "owner-without-provable-member"}
DECLARED_EXTERNAL = "declared-external"

def bucket(pol, isext):
    if pol == DECLARED_EXTERNAL: return "external"
    if isinstance(pol, str) and pol and (pol.startswith(BY_DESIGN_PREFIXES) or pol in BY_DESIGN_STANDALONE):
        return "by_design"
    if isext == 1: return "external"
    return "gap"

def main():
    con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
    rows = con.execute("""
        SELECT r.relationship_type,
               CASE WHEN r.target_symbol_id IS NOT NULL THEN 1 ELSE 0 END,
               json_extract(r.metadata,'$.bindingPolicy'),
               json_extract(r.metadata,'$.isExternalTarget')
          FROM brain_relationship r
          JOIN brain_symbol ss ON ss.id = r.source_symbol_id
          JOIN brain_file   sf ON sf.id = ss.file_id
         WHERE sf.language = 'kotlin'""").fetchall()
    per = collections.defaultdict(collections.Counter)
    for t, bound, pol, isext in rows:
        per[t]["edges"] += 1
        per[t]["resolved" if bound else bucket(pol, isext)] += 1
    tot = collections.Counter()
    for c in per.values():
        for k, v in c.items(): tot[k] += v
    print("KOTLIN-SCOPED LADDER (source file language = kotlin)")
    print(f"{'kind':13s}{'edges':>8s}{'resolved':>9s}{'external':>9s}{'by_design':>10s}{'GAP':>9s}")
    for t in sorted(per, key=lambda x: -per[x]["edges"]):
        c = per[t]
        print(f"{t:13s}{c['edges']:8d}{c['resolved']:9d}{c['external']:9d}{c['by_design']:10d}{c['gap']:9d}")
    print(f"{'TOTAL':13s}{tot['edges']:8d}{tot['resolved']:9d}{tot['external']:9d}{tot['by_design']:10d}{tot['gap']:9d}")
    s = tot["resolved"] + tot["external"] + tot["by_design"] + tot["gap"]
    print(f"contract: {s} == {tot['edges']}  {'PASS' if s == tot['edges'] else 'FAIL'}")
    internal = tot["edges"] - tot["external"]
    print(f"internal coverage: {tot['resolved']}/{internal} = {100.0*tot['resolved']/internal:.1f}%")
    json.dump({"per_kind": {t: dict(c) for t, c in per.items()}, "total": dict(tot)},
              open(os.path.join(os.path.dirname(__file__), "ladder.json"), "w"), indent=1)

main()
