import sqlite3,glob
db=glob.glob(".cmp/ab/whead/projects/*/brain.db")[0]
c=sqlite3.connect(f"file:{db}?mode=ro",uri=True)
q=lambda s:c.execute(s).fetchone()[0]
js=q("SELECT count(*) FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE f.language='json'")
ts=q("SELECT count(*) FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE f.language='typescript'")
tot=q("SELECT count(*) FROM brain_symbol")
print("=== SYMBOL & TOKEN SHARE BY LANGUAGE FAMILY ===")
print(f"  json symbols      : {js:,} / {tot:,} = {js/tot*100:.1f}%")
print(f"  typescript symbols: {ts:,} / {tot:,} = {ts/tot*100:.1f}%")
jt=q("SELECT COALESCE(sum(length(COALESCE(s.source_text,s.name))),0) FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE f.language='json'")
tt=q("SELECT COALESCE(sum(length(COALESCE(s.source_text,s.name))),0) FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id")
print(f"  json tokens       : {jt*0.255/1e6:.1f}M / {tt*0.255/1e6:.1f}M = {jt/tt*100:.1f}%")
print()
print("=== IF WE DID NOT EMBED STRUCTURAL-KEY LANGUAGES ===")
nonc=q("""SELECT COALESCE(sum(length(COALESCE(s.source_text,s.name))),0) FROM brain_symbol s
  JOIN brain_file f ON f.id=s.file_id WHERE f.language NOT IN ('json','yaml','markdown','sql','graphql')""")
print(f"  code-only tokens  : {nonc*0.255/1e6:.1f}M / {tt*0.255/1e6:.1f}M = {nonc/tt*100:.1f}%")
print(f"  time at 100k/min  : {nonc*0.255*60:.0f} min = {nonc*0.255/60:.1f} h  (vs 23.7h now)")
