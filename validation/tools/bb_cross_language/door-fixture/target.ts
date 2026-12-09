// door fixture: the symbol the MCP door asks about
export function doorTarget(n: number): number {
  return n + 1
}

export function doorSecond(n: number): number {
  return doorTarget(n)
}
