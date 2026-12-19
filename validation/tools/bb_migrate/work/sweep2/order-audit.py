import json,sys
from collections import defaultdict
d=json.load(open(sys.argv[1]))
g=d['dependencyGraph']
order=d['dependencyOrder']
pos={n:i for i,n in enumerate(order)}
print('=== ORDERING VIOLATIONS, and the DECLARATION reconciled ===')
viol=[e for e in g['edges'] if e['dependent'] in pos and e['dependency'] in pos and pos[e['dependent']]<pos[e['dependency']]]
print('edges:',len(g['edges']),' placed:',len(order),' VIOLATIONS:',len(viol))
for v in viol[:5]: print('   ',v)

om=g['omittedFromOrder']
cm=[o for o in om if o['reason']=='cycle-member']
bc=[o for o in om if o['reason']=='blocked-by-cycle']
planNames=set(p['componentName'] for p in d['plans'])
placed=set(order)
print()
print('declaration arithmetic:')
print('  placed %d + omitted %d = %d  vs requested %d  -> %s' % (len(placed),len(om),len(placed)+len(om),len(planNames), len(placed)+len(om)==len(planNames)))
print('  cycle-member %d + blocked-by-cycle %d = %d == omitted %d -> %s'%(len(cm),len(bc),len(cm)+len(bc),len(om),len(cm)+len(bc)==len(om)))
cycle_members=set(m for c in g['cycles'] for m in c)
print('  "N sit in a dependency cycle" N=%d, distinct declared cycle members=%d -> %s'%(len(cm),len(cycle_members),len(cm)==len(cycle_members)))
print('  every cycle-member truly in a declared cycle:', all(o['name'] in cycle_members for o in cm))
depends=defaultdict(set)
for e in g['edges']: depends[e['dependent']].add(e['dependency'])
def closure(n):
    out=set(); st=list(depends.get(n,()))
    while st:
        x=st.pop()
        if x in out: continue
        out.add(x); st.extend(depends.get(x,()))
    return out
false_bc=[o['name'] for o in bc if not (closure(o['name']) & cycle_members)]
print('  blocked-by-cycle entries without a real transitive cycle dependency:',len(false_bc),false_bc[:3])
print('  overlap placed & omitted:',len(placed & set(o['name'] for o in om)))
