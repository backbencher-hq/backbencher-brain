#!/usr/bin/env node
/**
 * [M14 #2931] Launcher for a local PRODUCTION build of the website, with the
 * env the real deployment would have.
 *
 * Why a launcher and not `next start` directly: the website's `.env.local`
 * holds the deployment's public Supabase keys + the Stripe webhook secret, but
 * NOT the server-only `SUPABASE_SERVICE_ROLE_KEY` (Vercel supplies it, see
 * #2919) nor a Stripe secret key. Next never reads the repo-root `.env.master`.
 * This loads both, then:
 *   - forces STRIPE_WEBHOOK_SECRET to the value in `website/.env.local`, so the
 *     process that VERIFIES and the probe that SIGNS use the same secret;
 *   - points the server at the TEST Stripe key, so the checkout E2E creates a
 *     test-mode session and never touches live Stripe.
 *
 * Usage: node _dev/m25_2931_serve.js [port]
 */

'use strict'

const fs = require('fs')
const path = require('path')
const { spawn } = require('child_process')

const ROOT = path.resolve(__dirname, '..')
const WEBSITE = path.join(ROOT, 'website')

function loadEnvFile(file, { override = false } = {}) {
  if (!fs.existsSync(file)) return false
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim())
    if (!m) continue
    const value = m[2].replace(/^["']|["']$/g, '')
    if (override || process.env[m[1]] === undefined || process.env[m[1]] === '') {
      process.env[m[1]] = value
    }
  }
  return true
}

loadEnvFile(path.join(ROOT, '.env.master'))
loadEnvFile(path.join(WEBSITE, '.env.local'), { override: true })

if (process.env.STRIPE_TEST_SECRET_KEY) {
  process.env.STRIPE_SECRET_KEY = process.env.STRIPE_TEST_SECRET_KEY
}
// M25_FLAG=off boots a server whose flag is OFF, for the live fail-closed check.
process.env.NEXT_PUBLIC_THEME_PURCHASES = process.env.M25_FLAG === 'off' ? 'false' : 'true'

const port = process.argv[2] || '3999'
const child = spawn('npx', ['next', 'start', '-p', port], {
  cwd: WEBSITE,
  env: process.env,
  stdio: 'inherit',
})
child.on('exit', (code) => process.exit(code ?? 0))
