"""TASK 2 — SPECIFY (do not fix) why `imports` rows are unresolved.

Every unresolved `imports` row carries `unresolved: true` and NO reason. This prints, per corpus:
  · the target SPELLING SHAPE (relative vs bare vs scoped vs file-extension),
  · whether the module it names EXISTS in the project's own file list,
  · whether the target is `module:*` (a namespace import) vs `module:item`,
so the resolver owner can see what was looked for and what it should have found.
RECEIPT beside the store's own imports totals.
"""
import sqlite3, sys, json, re, collections
db = sys.argv[1]; label = sys.argv[2] if len(sys.argv) > 2 else db
c = sqlite3.connect(f'file:{db}?mode=ro', uri=True); c.row_factory = sqlite3.Row
files = {r["relative_path"] for r in c.execute("SELECT relative_path FROM brain_file")}
dirs = set()
for f in files:
    parts = f.split("/")
    for i in range(1, len(parts)):
        dirs.add("/".join(parts[:i]))

total = c.execute("SELECT COUNT(*) FROM brain_relationship WHERE relationship_type='imports'").fetchone()[0]
unres = c.execute("""SELECT COUNT(*) FROM brain_relationship WHERE relationship_type='imports'
   AND target_symbol_id IS NULL AND json_extract(metadata,'$.isExternalTarget') IS NOT 1""").fetchone()[0]
print(f"=== {label}")
print(f"[receipt] imports total={total}  unresolved={unres}")

def shape(mod):
    if mod.startswith("./") or mod.startswith("../"): return "relative"
    if mod.startswith("/"): return "absolute"
    if mod.startswith("@"): return "scoped-bare"
    if re.search(r"\.[cm]?js$", mod): return "bare-with-js-ext"
    return "bare-package"

stat = collections.Counter(); examples = collections.defaultdict(list)
for r in c.execute("""SELECT id, target_external te, metadata md FROM brain_relationship
   WHERE relationship_type='imports' AND target_symbol_id IS NULL
     AND json_extract(metadata,'$.isExternalTarget') IS NOT 1"""):
    md = json.loads(r["md"] or "{}")
    te = r["te"] or ""
    mod = md.get("module") or (te.rsplit(":", 1)[0] if ":" in te else te)
    is_ns = te.endswith(":*")
    sh = shape(mod)
    # could the project answer it? resolve a relative specifier against plausible roots
    found = None
    if sh in ("relative", "absolute"):
        cand = mod.lstrip("./")
        for f in files:
            if f == cand or f.endswith("/" + cand) or f.startswith(cand.rstrip("/") + "/"):
                found = f; break
    else:
        for f in files:
            base = f.rsplit("/", 1)[-1]
            if base == mod or base == mod + ".js" or f.endswith("/" + mod + "/index.js"):
                found = f; break
    key = f"{sh} | {'namespace (:*)' if is_ns else 'item'} | {'module EXISTS in project' if found else 'module NOT in project'}"
    stat[key] += 1
    if len(examples[key]) < 3: examples[key].append((te, md.get("module"), found))

print("\n  target shapes of the unresolved rows:")
for k, v in stat.most_common():
    print(f"   {v:5d}  {k}")
    for e in examples[k]: print(f"          e.g. target={e[0]!r} module={e[1]!r} found={e[2]!r}")
