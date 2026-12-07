import sqlite3, glob
db = glob.glob(".cmp/ab/whead/projects/*/brain.db")[0]
c = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
def col(s): return ' '.join((s or '').split())

rows = c.execute("""SELECT s.name, s.qualified_name, s.symbol_type, s.docstring, s.source_text
                    FROM brain_symbol s""").fetchall()

# OLD text: (source_text || [name, qualified_name, docstring].join(" ")).slice(0,4000)
old_missing = 0
for name, qual, st, doc, src in rows:
    old = col(src) if src else col(' '.join(x for x in (name, qual, doc) if x))
    old = old[:4000]
    if name and col(name) not in col(old):
        old_missing += 1

print("=== OLD CODE: does the embedded text contain the symbol's OWN NAME? ===")
print(f"  symbols              : {len(rows):,}")
print(f"  OLD text missing name: {old_missing:,}  ({old_missing/len(rows)*100:.1f}%)")
print()
print("  Why: `source_text || fallback` meant source_text WINS outright.")
print("  A JSON/YAML/markdown symbol whose source_text is a whole table row")
print("  or a JSON object never contained its own key name in the vector.")
