import re
p='docs/index-integrity/BOARD.md'
s=open(p).read()
# The SUBSTANTIVE commit for each row: the one that made the fix, not the board/log commit
# that happens to name it. Where a commit message mentions a row only in a review-log title,
# the fix commit is the other one.
shas={
 'SC-16':'851cf3642','EN-2':'f3de0c05c','XL-4':'61efbfd0e','XL-10':'61efbfd0e',
 'XL-5':'02e1c1e16','XL-6':'02e1c1e16','XL-7':'91e05dfce','SC-1':'0ed84a524',
 'L-2':'35a5e9547','G-9':'3cfc0e21d','G-8':'3cfc0e21d','RV-A-2':'7a63eaded',
 'RV-A-3':'7a63eaded','G-3':'9f0e6fb0e','G-4':'9f0e6fb0e','G-6':'2bc887869',
 'G-7':'58a7a9f39','L-3':'10874d6b1','L-4':'08d141ca3','SC-25':'d434edca9',
 'EN-3':'0e1212f5d','EN-4':'0e1212f5d','SEM-3':'3cfc0e21d','XL-8':'bb081982e',
 'SC-27':'bc031f9fd','DW-1':'358969b59','DW-2':'23c254a52',
}
n=0
for rid,sha in shas.items():
    # replace ONLY this row's placeholder
    pat=re.compile(r"(\| `"+re.escape(rid)+r"`.*?)fix_commit: `(?:next|pending)`", re.S)
    new,c=pat.subn(r"\1fix_commit: `"+sha+"`", s, count=1)
    if c:
        s=new; n+=1
    else:
        print("NO MATCH:",rid)
open(p,'w').write(s)
print(f"replaced {n} placeholders with real SHAs")
