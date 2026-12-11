"""Compare the WAVE fix metrics (index-integrity campaign) between v0.2.4 and HEAD.
Each row is a fix the waves claim, with the query that measures it."""
import sqlite3, glob, sys

def open_ro(d):
    db = glob.glob(f"{d}/projects/*/brain.db")
    if not db: sys.exit(f"no store in {d}")
    c = sqlite3.connect(f"file:{db[0]}?mode=ro", uri=True); c.execute("PRAGMA query_only=1"); return c

def q(c, s):
    try: return c.execute(s).fetchone()[0]
    except Exception as e: return None

# (wave id, metric, sql)
CHECKS = [
 ("BASE", "files",            "SELECT count(*) FROM brain_file"),
 ("BASE", "symbols",          "SELECT count(*) FROM brain_symbol"),
 ("BASE", "relationships",    "SELECT count(*) FROM brain_relationship"),
 ("BASE", "imports",          "SELECT count(*) FROM brain_import"),

 # W1 — line_count is the file's own count, not MAX(symbol.endLine)
 ("W1",  "files line_count short vs max(sym end)", """
   SELECT count(*) FROM brain_file f WHERE EXISTS(
     SELECT 1 FROM brain_symbol s WHERE s.file_id=f.id
       AND (s.line_end IS NULL OR s.line_end > COALESCE(f.line_count,0)))"""),

 # IX-T1 — the owner span must enclose its child
 ("IX-T1","owners NOT containing their child", """
   SELECT count(*) FROM brain_symbol c JOIN brain_symbol o ON o.id=c.owner_symbol_id
    WHERE NOT (o.line_start < c.line_start AND o.line_end >= c.line_end)"""),
 ("IX-T1","two-node owner cycles", """
   SELECT count(*) FROM brain_symbol a JOIN brain_symbol b ON b.id=a.owner_symbol_id
    WHERE b.owner_symbol_id = a.id"""),

 # IX-T4 — bodies must not end mid-token
 ("IX-T4","bodies ending mid-token", """
   SELECT count(*) FROM brain_symbol
    WHERE source_text IS NOT NULL AND length(source_text)>0
      AND length(source_text) >= 3990
      AND substr(source_text,-1,1) GLOB '[A-Za-z0-9_]'"""),
 ("IX-T4","bodies at exactly 4000 chars", "SELECT count(*) FROM brain_symbol WHERE length(source_text)=4000"),

 # DB-T1 — flag seams must be populated
 ("DB-T1","is_override = 1",  "SELECT count(*) FROM brain_symbol WHERE is_override=1"),
 ("DB-T1","is_static = 1",    "SELECT count(*) FROM brain_symbol WHERE is_static=1"),
 ("DB-T1","is_abstract = 1",  "SELECT count(*) FROM brain_symbol WHERE is_abstract=1"),

 # B1 — FTS coverage must match the symbol count
 ("B1",  "FTS rows",          "SELECT count(*) FROM brain_symbol_content_fts"),
 ("B1",  "FTS shortfall",     """SELECT (SELECT count(*) FROM brain_symbol) - (SELECT count(*) FROM brain_symbol_content_fts)"""),

 # EN-T1 — inferredAt must not be later than its source, en masse
 ("EN-T1","inferredAt > source time_updated", """
   SELECT count(*) FROM brain_relationship
    WHERE json_extract(metadata,'$.inferredAt') IS NOT NULL
      AND json_extract(metadata,'$.inferredAt') > time_created"""),

 # X-lang / taint / embeddings
 ("XL",  "is_cross_language = 1", "SELECT count(*) FROM brain_relationship WHERE is_cross_language=1"),
 ("XL",  "with bridge_mechanism", "SELECT count(*) FROM brain_relationship WHERE is_cross_language=1 AND bridge_mechanism IS NOT NULL"),
 ("TAINT","taint rows",        "SELECT count(*) FROM brain_taint"),
 ("EMB", "embedding rows",     "SELECT count(*) FROM brain_semantic_embedding"),

 # enrichment honesty (the area the fixes target)
 ("EN",  "context NOT NULL",   "SELECT count(*) FROM brain_relationship WHERE context IS NOT NULL"),
 ("EN",  "confidence = 0.9",   "SELECT count(*) FROM brain_relationship WHERE confidence=0.9"),

 # resolution
 ("RES", "bound",              "SELECT count(*) FROM brain_relationship WHERE target_symbol_id IS NOT NULL"),
 ("RES", "contains dangling",  "SELECT count(*) FROM brain_relationship WHERE relationship_type='contains' AND target_symbol_id IS NULL"),
]

stores = sys.argv[1:]
cols = [open_ro(s) for s in stores]
print(f"{'':7} {'':44}" + "".join(f"{n:>14}" for n in ["v0.2.4","HEAD"]))
print("-"*7 + "-"*44 + "-"*14*len(cols))
for wid, label, sql in CHECKS:
    vals = [q(c, sql) for c in cols]
    cells = "".join(f"{v:>14,}" if isinstance(v,int) else f"{'n/a':>14}" for v in vals)
    if all(isinstance(v,int) for v in vals) and vals[0] is not None:
        delta = vals[1]-vals[0]
        mark = "" if delta==0 else ("  worse" if delta>0 and wid not in () else "")
        print(f"{wid:7} {label:44}{cells}   ({delta:+,})")
    else:
        print(f"{wid:7} {label:44}{cells}")
