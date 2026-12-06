import re, sys
def key(f,t): return (f.split("/repositories/")[-1], str(t))
# my instrument's DEFECT rows: file:line, target
mine=set()
for ln in open("uses-dump-1.txt"):
    p=ln.rstrip("\n").split("\t")
    if len(p)<5 or p[0] not in ("go_selector_use","identifier_usage"): continue
    loc=p[2]; f,_,line=loc.rpartition(":")
    mine.add((f,line,p[1]))
# gate's non-resolved rows: file:line, target
gate=set()
for ln in open("gate-caddy-whole-before.log"):
    p=ln.rstrip("\n").split("\t")
    if len(p)<5 or p[0]!="DUMP": continue
    loc=p[4]; f,_,line=loc.rpartition(":")
    gate.add((f,line,p[3]))
print("mine(DEFECT) rows:",len(mine))
print("gate non-resolved rows:",len(gate))
inter=mine & gate
print("INTERSECTION:",len(inter))
print("mine NOT in gate (=gate resolves them):",len(mine-gate))
print("gate NOT in mine:",len(gate-mine))
for x in sorted(mine-gate)[:8]: print("  resolved-by-gate:",x)
for x in sorted(inter)[:8]: print("  still-wall:",x)
