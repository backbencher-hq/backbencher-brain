// Structured logging — all output to stderr (stdout reserved for MCP JSON-RPC)
// Module-scoped loggers with level filtering

import { colorEnabled, dim, red, yellow } from "../cli/terminal-style"

export enum LogLevel {
  TRACE = 0,
  DEBUG = 1,
  INFO = 2,
  WARN = 3,
  ERROR = 4,
  SILENT = 5,
}

const LEVEL_LABELS: Record<LogLevel, string> = {
  [LogLevel.TRACE]: "TRACE",
  [LogLevel.DEBUG]: "DEBUG",
  [LogLevel.INFO]: "INFO",
  [LogLevel.WARN]: "WARN",
  [LogLevel.ERROR]: "ERROR",
  [LogLevel.SILENT]: "SILENT",
}

let globalLevel: LogLevel = LogLevel.INFO

// M22.W1: honor BB_LOG_LEVEL from the environment at module load. The CLI sets
// it in its preAction hook (--verbose/--quiet), and pool workers inherit the
// parent's env so workers honor the same level instead of being hard-pinned.
if (process.env.BB_LOG_LEVEL) {
  const parsed = Number(process.env.BB_LOG_LEVEL)
  // THE NAME→LEVEL DIRECTION IS THE ONE THAT WAS MISSING (ledger R10).
  //
  // `LEVEL_LABELS` is level→label (`{0:"TRACE",1:"DEBUG",…}`), and this lookup used it
  // in the OPPOSITE direction — `LEVEL_LABELS["DEBUG"]` — which is `undefined` for every
  // label, because the keys are the numeric enum members. So the documented
  // `BB_LOG_LEVEL=DEBUG` was silently inert: measured, `BB_LOG_LEVEL=DEBUG bb index`
  // emitted 0 DEBUG lines while `--verbose` emitted 2, and only an integer
  // (`BB_LOG_LEVEL=1`) ever took effect. An env var that the help text tells you to set
  // and that cannot do anything is the same class of defect as a health check that cannot
  // see a void: the instrument reports a level it never applied.
  const named = process.env.BB_LOG_LEVEL.toUpperCase()
  const byName = (Object.entries(LEVEL_LABELS) as Array<[string, string]>).find(
    ([, label]) => label === named,
  )
  if (byName !== undefined) {
    globalLevel = Number(byName[0]) as LogLevel
  } else if (!Number.isNaN(parsed) && parsed >= LogLevel.TRACE && parsed <= LogLevel.SILENT) {
    globalLevel = parsed as LogLevel
  }
}

export function setLogLevel(level: LogLevel): void {
  globalLevel = level
}

export function getLogLevel(): LogLevel {
  return globalLevel
}

export function setVerbose(verbose: boolean): void {
  globalLevel = verbose ? LogLevel.DEBUG : LogLevel.INFO
}

// M40.A9 purge: setQuiet() removed — zero callers in src/ or script/; the
// quiet path lives in BB_LOG_LEVEL (CLI --quiet, M22.W1).

export interface Logger {
  trace: (msg: string, context?: Record<string, any>) => void
  debug: (msg: string, context?: Record<string, any>) => void
  info: (msg: string, context?: Record<string, any>) => void
  warn: (msg: string, context?: Record<string, any>) => void
  error: (msg: string, context?: Record<string, any>) => void
}

function formatMessage(level: LogLevel, module: string, msg: string, context?: Record<string, any>): string {
  const now = new Date()
  const time = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}:${String(now.getSeconds()).padStart(2, "0")}`
  const label = LEVEL_LABELS[level]
  const ctx = context && Object.keys(context).length > 0 ? ` ${JSON.stringify(context)}` : ""
  const useColor = colorEnabled({ isTTY: process.stderr.isTTY === true })
  if (!useColor) return `[${label}] [${time}] [${module}] ${msg}${ctx}`
  // INFO/DEBUG are the background; WARN and ERROR are the lines a user must not miss. Dimming the
  // routine and colouring the exceptional is what makes the difference visible at a glance.
  const head = `[${label}] [${time}] [${module}]`
  const headColored = level === LogLevel.ERROR ? red(head, true) : level === LogLevel.WARN ? yellow(head, true) : dim(head, true)
  const msgColored = level === LogLevel.ERROR ? red(msg, true) : level === LogLevel.WARN ? yellow(msg, true) : msg
  const ctxColored = ctx ? dim(ctx, true) : ""
  return `${headColored} ${msgColored}${ctxColored}`
}

export function createLogger(module: string): Logger {
  return {
    trace(msg, context) {
      if (globalLevel <= LogLevel.TRACE) {
        process.stderr.write(formatMessage(LogLevel.TRACE, module, msg, context) + "\n")
      }
    },
    debug(msg, context) {
      if (globalLevel <= LogLevel.DEBUG) {
        process.stderr.write(formatMessage(LogLevel.DEBUG, module, msg, context) + "\n")
      }
    },
    info(msg, context) {
      if (globalLevel <= LogLevel.INFO) {
        process.stderr.write(formatMessage(LogLevel.INFO, module, msg, context) + "\n")
      }
    },
    warn(msg, context) {
      if (globalLevel <= LogLevel.WARN) {
        process.stderr.write(formatMessage(LogLevel.WARN, module, msg, context) + "\n")
      }
    },
    error(msg, context) {
      if (globalLevel <= LogLevel.ERROR) {
        process.stderr.write(formatMessage(LogLevel.ERROR, module, msg, context) + "\n")
      }
    },
  }
}
