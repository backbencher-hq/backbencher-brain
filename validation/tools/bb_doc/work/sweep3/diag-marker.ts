function numberAfter(text: string, marker: string): number | null {
  const at = text.indexOf(marker)
  if (at < 0) return null
  const before = text.slice(0, at).trimEnd()
  const digits = before.split(/[\s(]/).pop() ?? ""
  if (!digits.length) return null
  return [...digits].every((ch) => ch >= "0" && ch <= "9") ? Number(digits) : null
}
const good = "2 claims, 2 read directly from the index, resting on 2 sources (2 symbol)."
const bad = "2 claims, 2 read directly from the index, resting on 7 sources (2 symbol)."
console.log("good ->", numberAfter(good, "source(s)"))
console.log("bad  ->", numberAfter(bad, "source(s)"))
console.log("marker index in good:", good.indexOf("source(s)"))
console.log("text before marker:", JSON.stringify(good.slice(0, good.indexOf("source(s)"))))
// The word is `sources (2 symbol)` — the marker `source(s)` does not literally occur!
console.log("literal 'source(s)' occurs:", good.includes("source(s)"))
console.log("literal 'sources' occurs:", good.includes("sources"))
