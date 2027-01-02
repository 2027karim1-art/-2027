#!/usr/bin/env node
/**
 * Deploy the 14 hardened Supabase Edge Functions for project `afsusfwkwlknnkaxbcot`.
 *
 * Mirrors `scripts/apply-migrations.mjs` credentials convention:
 * reads `SUPABASE_ACCESS_TOKEN` or `~/.supabase/access-token`.
 *
 * Usage:
 *   node scripts/deploy-edge-functions.mjs --dry-run
 *   SUPABASE_ACCESS_TOKEN=<pat> node scripts/deploy-edge-functions.mjs
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || 'afsusfwkwlknnkaxbcot';
const FUNCTIONS_DIR = join(process.cwd(), 'supabase', 'functions');
const IS_DRY_RUN = process.argv.includes('--dry-run');

const HARDENED_EDGE_FUNCTIONS = [
  { name: 'whatsapp-inbound-webhook', verifyJwt: false },
  { name: 'telegram-intelligence-webhook', verifyJwt: false },
  { name: 'csp-report', verifyJwt: false },
  { name: 'debt-reminder-dispatch', verifyJwt: false },
  { name: 'debt-push-dispatch', verifyJwt: false },
  { name: 'autonomous-intelligence-worker', verifyJwt: false },
  { name: 'send-notification', verifyJwt: true },
  { name: 'invite-user', verifyJwt: true },
  { name: 'zatca-integration', verifyJwt: true },
  { name: 'fetch-exchange-rates-aden', verifyJwt: true },
  { name: 'part-search', verifyJwt: true },
  { name: 'vin-parts', verifyJwt: true },
  { name: 'ai-proxy', verifyJwt: true },
  { name: 'vin-decode', verifyJwt: true },
  { name: 'car-ai-assistant', verifyJwt: true },
  { name: 'ai-product-image', verifyJwt: true },
  { name: 'ai-part-lookup', verifyJwt: true },
  { name: 'validate-upload', verifyJwt: true },
  { name: 'get-products', verifyJwt: true },
];

function validateFunctionBundles() {
  const sharedSsrf = join(FUNCTIONS_DIR, '_shared', 'ssrf.ts');
  const sharedCors = join(FUNCTIONS_DIR, '_shared', 'cors.ts');
  if (!existsSync(sharedSsrf) || !existsSync(sharedCors)) {
    throw new Error('Missing shared Edge helper (_shared/ssrf.ts or _shared/cors.ts)');
  }
  for (const fn of HARDENED_EDGE_FUNCTIONS) {
    const entry = join(FUNCTIONS_DIR, fn.name, 'index.ts');
    if (!existsSync(entry)) {
      throw new Error(`Missing Edge Function entrypoint: ${entry}`);
    }
  }
}

function readAccessToken() {
  if (process.env.SUPABASE_ACCESS_TOKEN) {
    return process.env.SUPABASE_ACCESS_TOKEN.trim();
  }
  try {
    const tokenPath = join(process.env.USERPROFILE || process.env.HOME || '', '.supabase', 'access-token');
    return readFileSync(tokenPath, 'utf8').trim();
  } catch {
    return '';
  }
}

function main() {
  validateFunctionBundles();

  if (IS_DRY_RUN) {
    console.log(
      `[deploy-edge-functions] DRY RUN OK — validated ${HARDENED_EDGE_FUNCTIONS.length} functions for project ${PROJECT_REF}:`
    );
    for (const fn of HARDENED_EDGE_FUNCTIONS) {
      console.log(`  - ${fn.name} (verify_jwt=${String(fn.verifyJwt)})`);
    }
    return;
  }

  const token = readAccessToken();
  if (!token) {
    console.error('❌ SUPABASE_ACCESS_TOKEN env var is required (or ~/.supabase/access-token).');
    process.exit(1);
  }

  const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  for (const fn of HARDENED_EDGE_FUNCTIONS) {
    const args = ['--yes', 'supabase', 'functions', 'deploy', fn.name, '--project-ref', PROJECT_REF];
    if (!fn.verifyJwt) {
      args.push('--no-verify-jwt');
    }
    console.log(`[deploy-edge-functions] Deploying ${fn.name} -> ${PROJECT_REF} ...`);
    const res = spawnSync(npxCmd, args, {
      stdio: 'inherit',
      shell: process.platform === 'win32',
      env: { ...process.env, SUPABASE_ACCESS_TOKEN: token },
    });
    if (res.status !== 0) {
      console.error(`❌ Failed deploying ${fn.name} (exit ${String(res.status)})`);
      process.exit(res.status || 1);
    }
  }

  console.log(`✅ Deployed all ${HARDENED_EDGE_FUNCTIONS.length} Edge Functions to ${PROJECT_REF}.`);
}

main();
