import json,sys
d=json.load(open(sys.argv[1]))
sup={};unc={}
for p in d['plans']:
    for dep in p['dependencies']:
        if dep['status']=='supported':
            sup.setdefault((dep['source'],dep['target'],dep['confidence']),0)
            sup[(dep['source'],dep['target'],dep['confidence'])]+=1
        else:
            k=(dep['source'],dep['unsupportedReason'])
            unc[k]=unc.get(k,0)+1
print('plans=%d  supported KINDS=%d  uncertain KINDS=%d' % (len(d['plans']),len(sup),len(unc)))
for s in sorted(sup): print('   SUP %-22s -> %-18s conf=%.1f  x%d' % (s[0],s[1],s[2],sup[s]))
for u in sorted(unc)[:6]: print('   UNC %-22s %-18s x%d' % (u[0],u[1],unc[u]))
