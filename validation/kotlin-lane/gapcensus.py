"""KOTLIN LANE — the GAP census, scoped to Kotlin-source rows.

Contract: edges = resolved + external + by_design + GAP, for rows whose SOURCE file is Kotlin.
Every bucket is a DECISION about a row, derived from the row's own metadata + the corpus.
"""
import sqlite3, collections, json, re, sys, os
DB = os.environ.get("KT_DB", ".tmp-un3/kotlin/projects/a2e32d4ed2e5c742f38952967c3feb7ca4803a3b/brain.db")
con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)

BY_DESIGN_PREFIXES = ("refused-","withdrawn-","declined-","suppressed-")
BY_DESIGN_STANDALONE = {"terminal-local-binding","owner-without-provable-member"}
DECLARED_EXTERNAL = "declared-external"

def policy_bucket(pol, md_isext):
    if pol == DECLARED_EXTERNAL: return "external"
    if isinstance(pol,str) and pol and (pol.startswith(BY_DESIGN_PREFIXES) or pol in BY_DESIGN_STANDALONE): return "by_design"
    if md_isext == 1: return "external"
    return "unresolved"

sql = """
SELECT r.relationship_type,
       CASE WHEN r.target_symbol_id IS NOT NULL THEN 'resolved' END k,
       json_extract(r.metadata,'$.bindingPolicy') pol,
       json_extract(r.metadata,'$.isExternalTarget') isext
FROM brain_relationship r
JOIN brain_symbol ss ON ss.id = r.source_symbol_id
JOIN brain_file   sf ON sf.id = ss.file_id
WHERE sf.language = 'kotlin'
"""
rows = list(con.execute(sql))
per = collections.defaultdict(collections.Counter)
for t, k, pol, isext in rows:
    if k == 'resolved': per[t]['resolved'] += 1; per[t]['edges'] += 1
    else:
        b = policy_bucket(pol, isext); per[t][b] += 1; per[t]['edges'] += 1
tot = collections.Counter()
for t,c in per.items():
    for k2,v in c.items(): tot[k2]+=v
print("KOTLIN-SCOPED LADDER (source file language = kotlin)")
print(f"{'kind':13s}{'edges':>8s}{'resolved':>9s}{'external':>9s}{'by_design':>10s}{'GAP':>9s}")
for t in sorted(per, key=lambda x:-per[x]['edges']):
    c=per[t]
    print(f"{t:13s}{c['edges']:8d}{c['resolved']:9d}{c['external']:9d}{c['by_design']:10d}{c['unresolved']:9d}")
print(f"{'TOTAL':13s}{tot['edges']:8d}{tot['resolved']:9d}{tot['external']:9d}{tot['by_design']:10d}{tot['unresolved']:9d}")
print("contract:", tot['resolved']+tot['external']+tot['by_design']+tot['unresolved'], "==", tot['edges'])
json.dump({"per_kind":{t:dict(c) for t,c in per.items()},"total":dict(tot)}, open(".tmp-kotlin-lane/ladder-before.json","w"), indent=1)
