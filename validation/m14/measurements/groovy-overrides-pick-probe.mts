// DOES AN `overrides` EDGE RESOLVE TO THE *DECLARING PARENT* OR TO THE OVERRIDING METHOD ITSELF?
import { readFileSync } from "node:fs"
const gates = [
  "validation/m14/measurements/groovy-probe-300.txt",
]
for (const g of gates) {
  const t = readFileSync(g, "utf8")
  const m = /^overrides\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)/m.exec(t)
  console.log(g, "TABLE1 overrides edges/resolved/amb:", m ? [m[1],m[2],m[4]] : "n/a")
}
