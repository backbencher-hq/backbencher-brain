import { spawn } from "node:child_process"

export function runTool(target: string) {
  return spawn("python3", ["./tool.py", target])
}
