import re, sys, json
P="validation/m14/measurements/fsharp-arm-repos-2026-11-29.txt"
KEYS=["edges","resolved","collRes","amb","ambKind","unres","extOK","extQ","extFAIL","bindOK","bindQ","bindFAIL","causeOK","causeFAIL"]
tot={k:0 for k in KEYS}; rows=[]; files=0; admitted_total=11809
for line in open(P):
    parts=line.rstrip("\n").split("\t"); repo=parts[0]
    pop=next((x for x in parts if x.startswith("population: ") and "parsed of" in x), "")
    tr=next((x for x in parts if x.startswith("TOTAL")), None)
    if not tr: print(f"!! {repo}: NO TOTAL ROW (killed / refused) — UNMEASURED, not zero"); sys.exit(2)
    nums=[int(n) for n in tr.split()[1:]]
    if len(nums)!=len(KEYS): print(f"!! {repo}: TOTAL row has {len(nums)} columns, expected {len(KEYS)} — column order changed, refusing"); sys.exit(3)
    d=dict(zip(KEYS,nums)); rows.append((repo,d))
    m=re.search(r"(\d+) parsed of (\d+)", pop)
    if m: files+=int(m.group(2))
    for k in KEYS: tot[k]+=d[k]
    if tot["edges"] != tot["resolved"]+tot["amb"]+tot["unres"]+tot["bindOK"]+tot["bindQ"]+tot["bindFAIL"]+tot["extOK"]+tot["extQ"]+tot["extFAIL"]+tot["causeOK"]+tot["causeFAIL"]:
        print(f"!! closure FAILS at {repo}: the eleven terms do not partition edges"); sys.exit(4)
if tot["extFAIL"]>0: print(f"!! THE FALSIFIER FIRED: {tot['extFAIL']} refuted claim(s)")
print(f"projects {len(rows)}  admitted files {files} of {admitted_total}")
print(json.dumps({k:v for k,v in tot.items()}, indent=0))
print(f"resolved {100*tot['resolved']/tot['edges']:.1f}%  extOK {tot['extOK']}  extFAIL {tot['extFAIL']}  ext? {tot['extQ']}")
# THE PASTE-READY BLOCK: the exact text the artifact quotes, so prose and instrument cannot drift.
print("--- paste into FSHARP-GATE-ARM-<date>.md ---")
print(f"projects {len(rows)}  admitted files {files} of {admitted_total}")
print(f"edges {tot['edges']}  resolved {tot['resolved']}  collRes {tot['collRes']}  amb(decl) {tot['amb']}  amb(kind) {tot['ambKind']}")
print(f"unresolved {tot['unres']}  extOK {tot['extOK']}  ext? {tot['extQ']}  extFAIL {tot['extFAIL']}  bindOK {tot['bindOK']}  bind? {tot['bindQ']}  bindFAIL {tot['bindFAIL']}")
print(f"causeOK {tot['causeOK']}  causeFAIL {tot['causeFAIL']}")
print(f"resolved {100*tot['resolved']/tot['edges']:.1f}%  extOK {tot['extOK']}  extFAIL {tot['extFAIL']}  ext? {tot['extQ']}")
