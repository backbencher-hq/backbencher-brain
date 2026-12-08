"""PART 2 — the rows r1 (and the same-file pass) could not bind. For each: is there a PROVABLE
answer via the import chain, or is it a named class that must stay unresolved?

The lead asked specifically about express's 14 fromCrossFile + 3 importBound. This classifies the
whole POPULATION those came from, so the answer is measured rather than inspected case by case.

Buckets (mutually exclusive, receipted):
  UMD-NO-DECL        no declaration of that name anywhere in the project. moment(...)/external. NOT
                     rebindable, must stay unresolved-with-reason.
  MEMBER-CALL        the spelling has a dot — not a lexical name; this family never applies.
  IMPORT-PROVABLE    the source file imports a module that DECLARES the name -> provable target.
  DECLARED-IN-SOURCE the file itself declares it once, so the same-file pass owns it.
  AMBIGUOUS-IN-SOURCE the file declares it more than once -> must stay unresolved.
  ELSEWHERE-UNREACH  declared in the project but no import path reaches it.
"""
import sqlite3, sys, os, re, collections

DB, LABEL, ROOT = sys.argv[1], sys.argv[2], sys.argv[3]
c = sqlite3.connect(f'file:{DB}?mode=ro', uri=True); c.row_factory = sqlite3.Row
files = {r["relative_path"]: r["id"] for r in c.execute("SELECT id, relative_path FROM brain_file")}
fid = {v: k for k, v in files.items()}
decl_count = collections.Counter(); decl_by_file = collections.defaultdict(set)
for r in c.execute("SELECT name, file_id FROM brain_symbol"):
    fp = fid.get(r["file_id"])
    decl_count[r["name"]] += 1
    if fp: decl_by_file[fp].add(r["name"])

A = re.compile(r"^[0-9a-f]+:rel:file:(.+?):[^:]*:[a-z_]+:\d+$")
known = list(files)
def src_of(rid):
    m = A.match(rid or "")
    if m: return m.group(1)
    if not rid: return None
    best = None
    for p in known:
        if rid.endswith(p) or (":" + p) in rid:
            if best is None or len(p) > len(best): best = p
    return best

def resolve(own, spec):
    p = os.path.normpath(os.path.join(os.path.dirname(own), spec)).replace("\\", "/")
    for cand in (p, p+".js", p+".mjs", p+".cjs", p+"/index.js", p+".jsx", p+".ts"):
        if cand in files: return cand
    return None

imports_of = collections.defaultdict(list)
for r in c.execute("SELECT file_id f, import_path p, is_external e FROM brain_import"):
    if int(r["e"] or 0) == 1: continue
    fp = fid.get(r["f"])
    if fp: imports_of[fp].append(r["p"] or "")

# THE POPULATION: unbound rows the two passes own — r1 refusals + same-file-policy rows that are
# still unbound. Receipted so the reader knows exactly which rows this covers.
POP_SQL = """
  SELECT id, relationship_type t, target_external te,
         COALESCE(json_extract(metadata,'$.bindingPolicy'),'') pol
    FROM brain_relationship
   WHERE target_symbol_id IS NULL AND target_external IS NOT NULL
     AND COALESCE(json_extract(metadata,'$.bindingPolicy'),'') IN
         ('refused-r1-bare-leaf-unscoped','rebound-js-same-file-declaration')
"""
pop = c.execute(POP_SQL).fetchall()
total_unbound = c.execute("SELECT COUNT(*) c FROM brain_relationship WHERE target_symbol_id IS NULL AND target_external IS NOT NULL").fetchone()["c"]

buckets = collections.Counter(); provable = []; umd = []
for r in pop:
    name = r["te"] or ""; sp = src_of(r["id"])
    if not sp: buckets["NO-SOURCE"] += 1; continue
    if "." in name: buckets["MEMBER-CALL"] += 1; continue
    # A `contains` ROW IS A DECLARATION FACT, not a reference, and an `exports` ROW'S TARGET IS THE
    # RECEIVING MODULE'S BINDING - so for neither does "this file declares the name" mean the row
    # meant that declaration. My first version of THIS classifier ignored those two exclusions (the
    # module itself applies them) and reported 720 moment rows as "should have been taken" when 269
    # were `exports` and 1 was `contains`. A classifier that disagrees with the thing it audits had
    # better be the one that is wrong.
    if r["t"] in ("exports", "contains"):
        buckets[f"NOT-A-REFERENCE ({r['t']})"] += 1; continue
    local = decl_by_file.get(sp, ())
    if name in local:
        buckets["DECLARED-IN-SOURCE"] += 1; continue
    hit = None
    for spec in imports_of.get(sp, ()):
        if not (spec.startswith(".") or spec.startswith("/")): continue
        got = resolve(sp, spec)
        if got and name in decl_by_file.get(got, ()): hit = got; break
    if hit:
        buckets["IMPORT-PROVABLE"] += 1
        if len(provable) < 10: provable.append((sp, name, hit, r["t"]))
        continue
    if decl_count.get(name, 0) == 0:
        buckets["UMD-NO-DECL"] += 1
        if len(umd) < 5: umd.append((sp, name, r["t"]))
        continue
    buckets["ELSEWHERE-UNREACH"] += 1

n = sum(buckets.values())
print(f"[receipt] {LABEL}: unbound-with-spelling in the whole store = {total_unbound}")
print(f"[receipt]   of which the r1/same-file family owns           = {len(pop)}  (classified {n})")
assert n == len(pop), f"RECEIPT FAILED {n} != {len(pop)}"
for k, v in buckets.most_common():
    print(f"  {v:7d}  {k}")
print("\n  IMPORT-PROVABLE examples (a real answer exists via the import chain):")
for e in provable: print(f"    {e[0]}  {e[1]!r} -> {e[2]}  [{e[3]}]")
print("\n  UMD-NO-DECL examples (no declaration anywhere -> stays unresolved):")
for e in umd: print(f"    {e[0]}  {e[1]!r}  [{e[2]}]")
