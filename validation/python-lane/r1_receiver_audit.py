"""Receiver-root audit of the python r1-qualified-name resolved tier (read-only).

The 2026-12-09 checker (verify_resolved.py) tests two necessary conditions: the target NAME appears
near the source line, and the target FILE is reachable from an import in the source file. It does
NOT test that the receiver expression of a dotted binding (`kwargs.pop`, `module.__name__`,
`rule.methods`, `self.json.dumps`) can name the target's owner. This script groups every resolved
python-scoped r1-qualified-name row whose target file is NOT reached by an import of the receiver
root, so the refutable receiver-root picks can be counted and named.

Run: python3 validation/python-lane/r1_receiver_audit.py <brain.db> <corpus> [outfile]
"""
import sqlite3, json, sys, collections

DB, CORPUS = sys.argv[1], sys.argv[2]
OUT = sys.argv[3] if len(sys.argv) > 3 else None
c = sqlite3.connect(f'file:{DB}?mode=ro', uri=True); c.row_factory = sqlite3.Row
sym = {r['id']: dict(r) for r in c.execute("select * from brain_symbol")}
fmeta = {r['id']: dict(r) for r in c.execute("select * from brain_file")}
paths = set(v['relative_path'] for v in fmeta.values())
owner = {}
for r in c.execute("""select r.target_symbol_id tid, s.name sname, s.symbol_type stype, f.relative_path sp
  from brain_relationship r join brain_symbol s on s.id=r.source_symbol_id join brain_file f on f.id=s.file_id
  where r.relationship_type='contains' and r.target_symbol_id is not null"""):
    if r['stype'] in ('class', 'enum', 'interface'):
        owner.setdefault(r['tid'], []).append((r['sname'], r['sp']))
imp = collections.defaultdict(lambda: collections.defaultdict(list))
for r in c.execute("select f.relative_path p, i.imported_name nm, i.imported_as a, i.import_path ip from brain_import i join brain_file f on f.id=i.file_id"):
    imp[r['p']][r['a'] or r['nm'].split('.')[-1]].append((r['ip'], r['nm']))

def mod_files(src, spec):
    if spec.startswith('.'):
        n = len(spec) - len(spec.lstrip('.')); rest = spec.lstrip('.')
        parts = src.rsplit('/', 1)[0].split('/') if '/' in src else []
        up = n - 1
        if up > 0 and up <= len(parts): parts = parts[:-up]
        tail = rest.replace('.', '/')
        base = '/'.join([x for x in parts + ([tail] if tail else []) if x])
        return {base + '.py', base + '/__init__.py'}
    tail = spec.replace('.', '/')
    return {p for p in paths if p == tail + '.py' or p.endswith('/' + tail + '.py')
            or p == tail + '/__init__.py' or p.endswith('/' + tail + '/__init__.py')}

def line(sf, ln):
    try:
        return open(f'{CORPUS}/{sf}', errors='replace').read().split('\n')[ln - 1].strip()[:100]
    except Exception:
        return '?'

rows = []
for r in c.execute("""SELECT r.* FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id
  JOIN brain_file sf ON sf.id=ss.file_id WHERE sf.language='python' and r.target_symbol_id is not null"""):
    md = json.loads(r['metadata'] or '{}')
    if md.get('bindingBasis') != 'r1-qualified-name': continue
    ss = sym[r['source_symbol_id']]; ts = sym[r['target_symbol_id']]
    sf = fmeta[ss['file_id']]['relative_path']; tf = fmeta[ts['file_id']]['relative_path']
    q = md.get('qualified') or ''
    rows.append(dict(r=r, md=md, sf=sf, tf=tf, q=q, ts=ts))

groups = collections.defaultdict(list)
for x in rows:
    q = x['q']; root = q.split('.')[0] if '.' in q else ''
    sf, tf = x['sf'], x['tf']
    # matched import-rooted rows are NOT receiver-root suspects
    if root and root in imp.get(sf, {}):
        cands = set()
        for ip, nm in imp[sf][root]:
            cands |= mod_files(sf, ip)
            if nm and nm != '*':
                cands |= mod_files(sf, (ip + '.' + nm) if not ip.endswith('.') else ip + nm)
        if tf in cands: continue
    key = (q, x['ts']['name'], x['ts']['symbol_type'], tf, (owner.get(x['r']['target_symbol_id']) or [(None, None)])[0][0], x['r']['relationship_type'], x['md'].get('reasonCode'))
    groups[key].append((sf, x['r']['line_number']))

lines = []
lines.append(f"resolved python rows: {sum(1 for _ in rows)}  r1-qualified-name: {len(rows)}")
lines.append(f"receiver-root suspect groups: {len(groups)}  suspect rows: {sum(len(v) for v in groups.values())}")
for k, v in sorted(groups.items(), key=lambda kv: -len(kv[1])):
    lines.append(f"{len(v):3d} q={k[0]!r:50s} -> {k[1]} {k[2]} @ {k[3]} owner={k[4]} type={k[5]} rc={k[6]} | {v[0][0]}:{v[0][1]} :: {line(*v[0])!r}")
text = "\n".join(lines) + "\n"
print(text)
if OUT:
    open(OUT, 'w').write(text)
