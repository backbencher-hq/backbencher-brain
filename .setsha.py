import re
p='docs/index-integrity/BOARD.md'
s=open(p).read()
# The SUBSTANTIVE commit for each row: the one that made the fix, not the board/log commit
# that happens to name it. Where a commit message mentions a row only in a review-log title,
# the fix commit is the other one.
shas={
 'SC-16':'33afa8acc','EN-2':'6f1360bec','XL-4':'f5c9dbeb2','XL-10':'f5c9dbeb2',
 'XL-5':'00465dbf8','XL-6':'00465dbf8','XL-7':'72bd41873','SC-1':'7918192a5',
 'L-2':'3924d3792','G-9':'18ef0418d','G-8':'18ef0418d','RV-A-2':'887b8824e',
 'RV-A-3':'887b8824e','G-3':'51ce1e953','G-4':'51ce1e953','G-6':'d1cd8b649',
 'G-7':'7cb701fa1','L-3':'9a5ff55b5','L-4':'4b3a3bca3','SC-25':'489ad4157',
 'EN-3':'7c3c81923','EN-4':'7c3c81923','SEM-3':'18ef0418d','XL-8':'51f404c9b',
 'SC-27':'57a5c8e71','DW-1':'a14c2919a','DW-2':'44dce8dc0',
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
