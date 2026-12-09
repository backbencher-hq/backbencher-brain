export class AccountService {
  handleRequest(id: string): string {
    return `account:${id}`
  }
}

export interface Ledger {
  post(amount: number): void
}

export function computeTotal(items: number[]): number {
  return items.reduce((a, b) => a + b, 0)
}

// A name declared ONLY in this file.
export const OnlyHere = 42

// Shadow: a symbol named `Shared` declared in src/app.ts AND src/other.ts
export function Shared(): string {
  return "app"
}

