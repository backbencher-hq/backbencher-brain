import { spawn } from "node:child_process"

export function runCheck(): void {
  spawn("python3", ["tools/check.py"], { stdio: "inherit" })
}
