import fs from 'node:fs'
const mod = await import('<corpus-root>/mcp/backbencher-brain/dist/engine-7HKHLVGU.js')
const content = fs.readFileSync('<corpus-root>/mcp/backbencher-brain/.corpus/react/packages/react-client/src/ReactFlightClient.js','utf8')
for (const lang of ['javascript','typescript','tsx']) {
  const p = await mod.getParser(lang)
  const t = p.parse(content)
  const err = t.rootNode.hasError
  let firstErr = null
  if (err) {
    const walk = (n) => {
      if (firstErr) return
      if (n.type === 'ERROR' || n.isMissing) { firstErr = { type: n.type, row: n.startPosition.row+1, text: n.text.slice(0,60) }; return }
      for (let i=0;i<n.namedChildCount;i++) walk(n.namedChild(i))
    }
    walk(t.rootNode)
  }
  console.log(`${lang.padEnd(11)} hasError=${err}`, firstErr ? JSON.stringify(firstErr) : '')
}
