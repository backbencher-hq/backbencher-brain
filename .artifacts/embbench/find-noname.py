import sqlite3, glob
db = glob.glob(".cmp/ab/whead/projects/*/brain.db")[0]
c = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
STRUCT = {'json','yaml','markdown','sql','graphql','xml','csv','ini','toml'}
DATA = {'property','constant','variable','enum_member','field'}
def col(s): return ' '.join((s or '').split())

rows = c.execute("""SELECT s.name, s.qualified_name, s.symbol_type, s.docstring,
                           s.source_text, f.language
                    FROM brain_symbol s LEFT JOIN brain_file f ON f.id = s.file_id""").fetchall()

for name, qual, st, doc, src, lang in rows:
    nm = col(name); dc = col(doc); k = (st or '').lower(); lg = (lang or '').lower()
    if lg in STRUCT:
        t = nm
    elif k in DATA:
        t = f"{nm} {dc}"
    else:
        t = f"{nm} {dc} {col((src or '')[:300])}"
    t = col(t) or col(qual) or nm or 'symbol'
    if name and col(name) not in t:
        print("MISSING OWN NAME")
        print(f"  name       : {name!r}")
        print(f"  type/lang  : {st} / {lang}")
        print(f"  qual       : {qual!r}")
        print(f"  built text : {t[:120]!r}")
        break
else:
    print("no symbol is missing its own name")
