import { run } from "./probe"
const { res } = await run("import { default as X } from './m'\nX()\n", "probe.ts")
for (const r of (res.relationships as any[])) if (["calls","imports"].includes(r.type)) console.log(r.type, JSON.stringify(r.target), JSON.stringify(r.metadata))
