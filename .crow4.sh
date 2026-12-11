#!/bin/bash
git log --format="%h|%s" 2>/dev/null > .log.txt
while IFS= read -r id; do
  hit=$(awk -F'|' -v id="$id" '{s=$2; gsub(/[^A-Za-z0-9-]/," ",s); n=split(s,a," "); for(i=1;i<=n;i++) if(a[i]==id){print $1" "substr($2,1,66); next}}' .log.txt | head -2)
  if [ -n "$hit" ]; then echo "=== $id"; echo "$hit" | sed 's/^/   /'
  else echo "=== $id  <<< NO COMMIT NAMES IT"; fi
done < .placeholders.txt
