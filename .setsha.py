import re
p='docs/index-integrity/BOARD.md'
s=open(p).read()
# The SUBSTANTIVE commit for each row: the one that made the fix, not the board/log commit
# that happens to name it. Where a commit message mentions a row only in a review-log title,
# the fix commit is the other one.
shas={
 'SC-16':'2d130cff0','EN-2':'575f8a99d','XL-4':'18889baea','XL-10':'18889baea',
 'XL-5':'ec73f724d','XL-6':'ec73f724d','XL-7':'c108257c7','SC-1':'32885135e',
 'L-2':'14217ff4a','G-9':'5fad05499','G-8':'5fad05499','RV-A-2':'f023ef05e',
 'RV-A-3':'f023ef05e','G-3':'02fa1bd3f','G-4':'02fa1bd3f','G-6':'99d06b6bc',
 'G-7':'bfd32d570','L-3':'0ef6f8d21','L-4':'0a1076000','SC-25':'1fb3bf4fc',
 'EN-3':'6b773a006','EN-4':'6b773a006','SEM-3':'5fad05499','XL-8':'b50163ede',
 'SC-27':'b2afbc843','DW-1':'48cceb8d0','DW-2':'68dcb6197',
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
