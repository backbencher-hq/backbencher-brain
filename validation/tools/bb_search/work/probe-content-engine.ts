// Direct engine probe: what does searchContent itself declare, and what rows come back?
import { searchContent } from "../../../../src/intelligence/search/content-search"
const P = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const q = process.argv[2] ?? "ArpSpoofer"
const r: any = await searchContent(P as any, q, { maxResults: 1000, offset: 0 })
console.log(JSON.stringify({
  query: q, searchMode: r.searchMode, length: r.length, totalMatches: r.totalMatches,
  truncated: r.truncated, truncationReason: r.truncationReason, matchMode: r.matchMode,
  bodyCoverage: r.bodyCoverage, rankedMatches: r.rankedMatches,
  firstNames: r.slice(0, 5).map((x: any) => x.symbolName),
}, null, 2))
