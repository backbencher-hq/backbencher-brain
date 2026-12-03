import { ASTEngine } from "../../../src/ast/engine"
// THE BRIEF'S TRAP: is `class="btn"` treated as a NAME (an edge) or correctly ignored?
const doc = `<!DOCTYPE html><html><body>
<button class="btn btn-primary" id="go">Go</button>
<div class="btn"></div>
<my-element class="btn"></my-element>
<a class="btn" href="page.html">p</a>
</body></html>`
const r:any = await ASTEngine.parseFile("/corpus/Proj/x.html", doc, { projectRoot: "/corpus/Proj" } as any)
console.log("symbols:", (r.symbols??[]).map((s:any)=>s.name).join(", "))
console.log("any edge whose target is 'btn' or 'btn-primary':",
  (r.relationships??[]).filter((e:any)=>e.target==="btn"||e.target==="btn-primary").length)
console.log("edges:", (r.relationships??[]).map((e:any)=>`${e.type}:${e.target}`).join(" "))
