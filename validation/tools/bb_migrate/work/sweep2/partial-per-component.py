import json,sys
# ATTACK 4: does PARTIAL dictionary coverage collapse into one per-plan verdict?
# A plan must mark its mapped libraries `supported` and the rest `uncertain` — in the
# SAME plan. If one verdict covered the plan, the mapped library would be promoted to
# "missing data" or the unmapped one promoted to "supported".
d=json.load(open(sys.argv[1]))
mixed=0; allsup=0; allunc=0; promoted=[]
for p in d['plans']:
    st=[x['status'] for x in p['dependencies']]
    s=st.count('supported'); u=st.count('uncertain')
    if s>0 and u>0: mixed+=1
    elif s>0 and u==0: allsup+=1
    elif s==0 and u>0: allunc+=1
    # the defect would be a dependency whose source HAS a row for this pair but is
    # marked uncertain, or one with NO row marked supported.
    for dep in p['dependencies']:
        if dep['status']=='supported' and (dep['target'] is None or dep['confidence']<=0):
            promoted.append((p['componentName'],dep['source'],dep['target'],dep['confidence']))
print('%-8s plans=%d  MIXED(supported+uncertain in one plan)=%d  all-supported=%d  all-uncertain=%d'
      % (sys.argv[1].split('/')[-1].replace('.json',''), len(d['plans']), mixed, allsup, allunc))
print('   promoted-to-supported-without-a-real-target:', len(promoted), promoted[:3])
