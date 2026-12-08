"""CLASS A — every resolved row whose SOURCE FILE declares the target's name, yet the row bound a
declaration in a DIFFERENT file. This is the fix target: the right answer was in the caller's own
file and another file's copy was chosen.

WHY THIS CLASS AND NOT ALL WRONG ROWS. The lead's r1 scoping pass now withdraws cross-file bindings
whose import graph does not reach the target. Class A is the subset that survives that reasoning
because a same-file declaration is the STRONGER fact: lexical scope cannot be overridden by a
qualified-name match, so if the source file declares the name, that declaration is what a bare
reference in that file means.

WHAT THIS SCRIPT DOES NOT DECIDE — it cannot, from the store alone — is whether the ROW's own line is
a usage of the file's binding or of a same-named import/local from elsewhere. That is why every row
is also classified by HOW the source file comes to have the name:
   LOCAL     the name is declared at the source file's own top level (the strong case)
   NESTED    the name is declared inside a function/scope in the source file
   IMPORTED  the source file imports the name (so the cross-file binding may be RIGHT — a re-export)
Rows whose name arrives by IMPORT are reported separately and NOT counted as fix targets.

RECEIPT: every row's source file is resolved from the ROW ID (source_symbol_id is NULL on most
rows), and the count of rows examined is printed against the store's resolved total.
"""
import sqlite3, sys, json, os, re, collections

DB, LABEL, ROOT = sys.argv[1], sys.argv[2], sys.argv[3]
c = sqlite3.connect(f'file:{DB}?mode=ro', uri=True); c.row_factory = sqlite3.Row

resolved_total = c.execute("SELECT COUNT(*) FROM brain_relationship WHERE target_symbol_id IS NOT NULL").fetchone()[0]

files = {}                      # rel_path -> language
for r in c.execute("SELECT id, relative_path, language FROM brain_file"):
    files[r["relative_path"]] = r["language"]
fid_path = {r["id"]: r["relative_path"] for r in c.execute("SELECT id, relative_path FROM brain_file")}

BY_ID = {}                      # symbol id -> dict
for r in c.execute("""SELECT id, name, file_id, line_start, symbol_type, owner_symbol_id, scope_kind
                      FROM brain_symbol"""):
    BY_ID[r["id"]] = r

# name -> set of files declaring it, and per-file the declared names with their scope kind
decl_by_file = collections.defaultdict(set)
decl_kind = collections.defaultdict(list)     # (file, name) -> [ (scope_kind, owner_symbol_id) ]
for sid, s in BY_ID.items():
    fp = fid_path.get(s["file_id"])
    if not fp: continue
    decl_by_file[fp].add(s["name"])
    decl_kind[(fp, s["name"])].append((s["scope_kind"], s["owner_symbol_id"]))

ROW_A = re.compile(r"^[0-9a-f]+:rel:file:(.+?):[^:]*:[a-z_]+:\d+$")

def row_source_file(row_id, known):
    m = ROW_A.match(row_id or "")
    if m: return m.group(1)
    if not row_id: return None
    best = None
    for p in known:
        if row_id.endswith(p) or (":" + p) in row_id:
            if best is None or len(p) > len(best): best = p
    return best

# names the source file IMPORTS — a same-named local is NOT a lexical fact then
imported_names = collections.defaultdict(set)
for r in c.execute("""SELECT id, metadata FROM brain_relationship WHERE relationship_type='imports'"""):
    md = json.loads(r["metadata"] or "{}")
    src = row_source_file(r["id"], files)
    if not src: continue
    for b in (md.get("importedBindings") or []):
        if isinstance(b, str): imported_names[src].add(b.split(" as ")[-1].strip())
        elif isinstance(b, dict):
            for k in ("local", "alias", "imported", "name"):
                if isinstance(b.get(k), str): imported_names[src].add(b[k])

_lcache = {}
def _lines(rel):
    """The source file's lines, or None when it is not on disk. Cached per file."""
    if rel in _lcache: return _lcache[rel]
    got = None
    p = os.path.join(ROOT, rel)
    try:
        with open(p, "r", encoding="utf-8", errors="replace") as fh:
            got = fh.read().split("\n")
    except OSError:
        got = None
    _lcache[rel] = got
    return got

rows = c.execute("""SELECT r.id, r.relationship_type t, r.target_symbol_id tsid, r.line_number ln,
                           r.source_symbol_id ssid, r.metadata md, r.target_external te
                    FROM brain_relationship r WHERE r.target_symbol_id IS NOT NULL""").fetchall()

classA = []; by_local = collections.Counter(); samples = []
examined = 0
for r in rows:
    examined += 1
    tgt = BY_ID.get(r["tsid"])
    if not tgt: continue
    src = row_source_file(r["id"], files)
    if not src: continue
    tgt_file = fid_path.get(tgt["file_id"])
    if not tgt_file: continue
    if src == tgt_file: continue                       # not cross-file
    name = tgt["name"]
    if name not in decl_by_file.get(src, ()): continue  # source does NOT declare the name
    t_row = r["t"]
    kinds = decl_kind.get((src, name), [])
    # A COMMONJS REQUIRE ALIAS IS AN IMPORT, whatever the symbol table calls it. express's
    # `var shouldSkipQuery = require('./support/utils').shouldSkipQuery` declares a `variable`
    # symbol in the file, so a declaration-existence test alone calls it LOCAL — and that is wrong:
    # the name arrives from another module and the cross-file binding may well be right.
    # Detected from the SOURCE LINE, which is the only place the `require` is visible.
    src_lines = _lines(src)
    require_bound = False
    if src_lines:
        for i in range(min(len(src_lines), 400)):
            ln_txt = src_lines[i]
            if re.search(r"\b(?:var|let|const)\s+" + re.escape(name) + r"\s*=\s*require\s*\(", ln_txt) \
               or re.search(r"\b" + re.escape(name) + r"\s*=\s*require\s*\([^)]*\)\s*\." + re.escape(name), ln_txt) \
               or re.search(r"\{[^}]*\b" + re.escape(name) + r"\b[^}]*\}\s*=\s*require\s*\(", ln_txt):
                require_bound = True
                break
    # AN `exports` ROW IS NOT A REFERENCE TO A LOCAL. Its target is the RECEIVING module's binding,
    # so "the source file also declares the name" says nothing about which name the row meant.
    # react's fixtures/flight-ssr-bench/print-helpers.js:54 is `module.exports = {printGrid}` and the
    # store bound it to bench-server.js:20 — which is `const {printGrid} = require('./print-helpers')`
    # — i.e. the CORRECT receiver. Counting these as class A would have handed the lead 2,850 fake
    # fix targets on react alone.
    if t_row == "exports":
        shape = "EXPORT-ROW (not a reference to a local)"
    elif require_bound or name in imported_names.get(src, set()):
        shape = "IMPORTED"
    elif any((k or "").lower() in ("", "module", "file", "global") for k, _ in kinds):
        shape = "LOCAL"
    else:
        shape = "NESTED"
    by_local[shape] += 1
    classA.append({
        "sourceFile": src, "line": r["ln"], "type": r["t"], "name": name,
        "boundTo": tgt_file, "boundLine": tgt["line_start"], "shape": shape,
        "rowId": r["id"],
    })

print(f"[receipt] {LABEL}: resolved={resolved_total}  rows examined={examined}")
assert examined == resolved_total, f"RECEIPT FAILED: examined {examined} != resolved {resolved_total}"
print(f"[receipt] OK — every resolved row examined")
EXCLUDED = {"IMPORTED", "EXPORT-ROW (not a reference to a local)"}
strong = [x for x in classA if x["shape"] == "LOCAL"]
nested = [x for x in classA if x["shape"] == "NESTED"]
excluded = [x for x in classA if x["shape"] in EXCLUDED]
print(f"\nROWS whose source file declares the name and the target is elsewhere: {len(classA)}")
for k, v in by_local.most_common():
    tag = ""
    if k == "LOCAL": tag = "   <- FIX TARGET: a top-level declaration in the caller's own file"
    elif k == "NESTED": tag = "   <- fix target (weaker): declared in a nested scope in the same file"
    else: tag = "   <- NOT a fix target (see note in the doc)"
    print(f"   {v:6d}  {k}{tag}")
print(f"\n  CLASS A FIX TARGETS = LOCAL + NESTED = {len(strong)} + {len(nested)} = {len(strong)+len(nested)}")
print(f"  EXCLUDED (imported name / export receiver) = {len(excluded)}")
print("\nby relationship type:")
for k, v in collections.Counter(x["type"] for x in classA).most_common():
    print(f"   {v:6d}  {k}")

print("\n--- LOCAL samples (up to 10) ---")
for x in [y for y in classA if y["shape"] == "LOCAL"][:10]:
    print(f"  {x['sourceFile']}:{x['line']}  {x['type']}  {x['name']!r} -> {x['boundTo']}:{x['boundLine']}")
print("\n--- IMPORTED samples (up to 6) — NOT fix targets, a re-export may make these RIGHT ---")
for x in [y for y in classA if y["shape"] == "IMPORTED"][:6]:
    print(f"  {x['sourceFile']}:{x['line']}  {x['type']}  {x['name']!r} -> {x['boundTo']}:{x['boundLine']}")

out = f"<corpus-root>/mcp/backbencher-brain/.tmp-js-lane/classA-{LABEL}.json"
json.dump({"receipt": {"resolved": resolved_total, "examined": examined},
           "shapes": dict(by_local), "rows": classA}, open(out, "w"), indent=1)
print(f"\nwritten: {out}")
