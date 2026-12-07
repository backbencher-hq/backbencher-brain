import sqlite3, glob, sys
def open_ro(d):
    db = glob.glob(f"{d}/projects/*/brain.db")[0]
    c = sqlite3.connect(f"file:{db}?mode=ro&immutable=1", uri=True); return c
def q(c,s):
    try: return c.execute(s).fetchone()[0]
    except Exception: return None

CH = [
 ("BASE","files","SELECT count(*) FROM brain_file"),
 ("BASE","symbols","SELECT count(*) FROM brain_symbol"),
 ("BASE","relationships","SELECT count(*) FROM brain_relationship"),
 ("BASE","languages","SELECT count(DISTINCT language) FROM brain_file WHERE language IS NOT NULL AND language<>''"),

 # IX-T1 owner span must enclose child
 ("IX-T1","owners NOT enclosing child","SELECT count(*) FROM brain_symbol c JOIN brain_symbol o ON o.id=c.owner_symbol_id WHERE o.line_start IS NOT NULL AND c.line_start IS NOT NULL AND NOT (o.line_start < c.line_start AND o.line_end >= c.line_end)"),
 ("IX-T1","owner cycles (2-node)","SELECT count(*) FROM brain_symbol a JOIN brain_symbol b ON b.id=a.owner_symbol_id WHERE b.owner_symbol_id=a.id"),

 # IX-T4 mid-token truncation
 ("IX-T4","bodies at 3990+ chars","SELECT count(*) FROM brain_symbol WHERE source_text IS NOT NULL AND length(source_text)>=3990"),
 ("IX-T4","...ending mid-token","SELECT count(*) FROM brain_symbol WHERE source_text IS NOT NULL AND length(source_text)>=3990 AND substr(source_text,-1,1) GLOB '[A-Za-z0-9_]'"),

 # DB-T1 flag columns
 ("DB-T1","is_override=1","SELECT count(*) FROM brain_symbol WHERE is_override=1"),
 ("DB-T1","is_static=1","SELECT count(*) FROM brain_symbol WHERE is_static=1"),
 ("DB-T1","is_abstract=1","SELECT count(*) FROM brain_symbol WHERE is_abstract=1"),
 ("DB-T1","is_getter=1","SELECT count(*) FROM brain_symbol WHERE is_getter=1"),
 ("DB-T1","is_setter=1","SELECT count(*) FROM brain_symbol WHERE is_setter=1"),

 # W1 line_count honest
 ("W1","files where max(sym line_end) > line_count","SELECT count(*) FROM brain_file f WHERE EXISTS(SELECT 1 FROM brain_symbol s WHERE s.file_id=f.id AND s.line_end > COALESCE(f.line_count,0))"),
 ("W1","files with line_count NULL/0","SELECT count(*) FROM brain_file WHERE line_count IS NULL OR line_count=0"),

 # resolution + enrichment
 ("RES","bound","SELECT count(*) FROM brain_relationship WHERE target_symbol_id IS NOT NULL"),
 ("RES","contains dangling","SELECT count(*) FROM brain_relationship WHERE relationship_type='contains' AND target_symbol_id IS NULL"),
 ("EN","context NOT NULL","SELECT count(*) FROM brain_relationship WHERE context IS NOT NULL"),
 ("EN","bindingPolicy tags","SELECT count(*) FROM brain_relationship WHERE metadata LIKE '%bindingPolicy%'"),
 ("EN","isExternalTarget","SELECT count(*) FROM brain_relationship WHERE json_extract(metadata,'$.isExternalTarget')=1"),
 ("EN","contradictory (null tgt + basis)","SELECT count(*) FROM brain_relationship WHERE target_symbol_id IS NULL AND json_extract(metadata,'$.bindingBasis') IS NOT NULL"),

 # cross-language / taint / embeddings
 ("XL","cross-language rows","SELECT count(*) FROM brain_relationship WHERE is_cross_language=1"),
 ("XL","...with mechanism","SELECT count(*) FROM brain_relationship WHERE is_cross_language=1 AND bridge_mechanism IS NOT NULL"),
 ("TAINT","taint rows","SELECT count(*) FROM brain_taint"),
 ("EMB","embeddings","SELECT count(*) FROM brain_semantic_embedding"),
]
stores=sys.argv[1:]; cols=[open_ro(s) for s in stores]
names=["v0.2.4","HEAD"][:len(cols)]
print(f"{'':7}{'':44}"+"".join(f"{n:>15}" for n in names))
print("-"*7+"-"*44+"-"*(15*len(names)))
for wid,label,sql in CH:
    vals=[q(c,sql) for c in cols]
    cells="".join(f"{v:>15,}" if isinstance(v,int) else f"{'n/a':>15}" for v in vals)
    d=""
    if all(isinstance(v,int) for v in vals) and len(vals)>1:
        d=f"   {vals[1]-vals[0]:+,}"
    print(f"{wid:7}{label:44}{cells}{d}")
