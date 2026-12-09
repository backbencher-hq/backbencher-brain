import React from "react"

export function useThing(): number {
  return 1
}

export function TsxComponent(): JSX.Element {
  const n = useThing()
  return <div>{n}</div>
}
