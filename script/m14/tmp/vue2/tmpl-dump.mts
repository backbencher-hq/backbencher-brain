const file = process.argv[2]
const { readFileSync } = await import("node:fs")
const content = readFileSync(file, "utf8")
const { parseVue } = await import("../vue-mr/harness")
const root = await parseVue(content)
function dump(n: any, d = 0, max = 999) {
  if (d > max) return
  const t = n.type
  if (["template_element", "interpolation", "directive_attribute", "attribute", "quoted_attribute_value", "attribute_value", "raw_text", "element", "text"].includes(t) || d <= 3)
    console.log("  ".repeat(d) + t + "  " + JSON.stringify(String(n.text).slice(0, 70)))
  for (let i = 0; i < n.namedChildCount; i++) dump(n.namedChild(i), d + 1, max)
}
dump(root, 0, 5)
