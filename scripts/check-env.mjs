// TeamFlow pre-flight env check (cross-platform: Windows/macOS/Linux).
// Run BEFORE `npm run seed` to catch the Atlas paste mistakes that otherwise
// surface as a slow, cryptic Mongoose timeout:
//   node scripts/check-env.mjs           shape checks only (instant, offline)
//   node scripts/check-env.mjs --ping    shape checks + a short real connection
//                                        test that classifies auth vs network
//                                        failures. Writes nothing to the DB.
// Secret values (URI, password, JWT secrets) are never printed.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const apiEnvPath = join(root, 'apps/api/.env');
const webEnvPath = join(root, 'apps/web/.env');
const ping = process.argv.includes('--ping');

let failures = 0;
let warnings = 0;
function pass(msg) { console.log(`  PASS  ${msg}`); }
function warn(msg) { warnings += 1; console.log(`  WARN  ${msg}`); }
function fail(msg) { failures += 1; console.log(`  FAIL  ${msg}`); }

function parseEnv(path) {
  const values = {};
  if (!existsSync(path)) return values;
  for (const rawLine of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (!match) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    values[match[1]] = value;
  }
  return values;
}

console.log('TeamFlow pre-flight check');
console.log('=========================');

// --- Node version -----------------------------------------------------------
const [nodeMajor, nodeMinor] = process.versions.node.split('.').map(Number);
if (nodeMajor > 20 || (nodeMajor === 20 && nodeMinor >= 19)) {
  pass(`Node ${process.versions.node} (needs >=20.19)`);
} else {
  fail(`Node ${process.versions.node} is too old. Install Node 20.19+ (or current LTS) and re-run npm install.`);
}

// --- Env files exist --------------------------------------------------------
console.log('\nEnv files');
if (existsSync(apiEnvPath)) pass('apps/api/.env exists');
else fail('apps/api/.env is missing. Run: npm run setup:env');
if (existsSync(webEnvPath)) pass('apps/web/.env exists');
else fail('apps/web/.env is missing. Run: npm run setup:env');
if (existsSync(join(root, '.env'))) {
  warn('A .env also exists in the repo root. TeamFlow reads apps/api/.env and apps/web/.env only — make sure your Atlas URI is in apps/api/.env, not the root file.');
}

const api = parseEnv(apiEnvPath);
const web = parseEnv(webEnvPath);

// --- MONGODB_URI shape ------------------------------------------------------
console.log('\nMongoDB connection string (value hidden)');
const uri = api.MONGODB_URI ?? '';
let uriShapeOk = false;
let isAtlas = false;
if (!uri) {
  fail('MONGODB_URI is empty in apps/api/.env. Paste your Atlas connection string there and save (Ctrl+S).');
} else if (/<[^>]+>/.test(uri)) {
  fail('MONGODB_URI still contains a <placeholder> such as <password>. Replace it with the real Atlas database username/password (Database Access in Atlas), keep /teamflow before the ?, and save.');
} else if (!uri.startsWith('mongodb://') && !uri.startsWith('mongodb+srv://')) {
  fail('MONGODB_URI does not start with mongodb:// or mongodb+srv://. Re-copy it from Atlas: Connect -> Drivers.');
} else {
  isAtlas = uri.startsWith('mongodb+srv://');
  const atCount = (uri.match(/@/g) ?? []).length;
  if (atCount > 1) {
    fail('MONGODB_URI contains more than one "@". Your Atlas password almost certainly contains a special character (like @) that must be URL-encoded, or use a letters/numbers-only password. Encode: @ -> %40, : -> %3A, / -> %2F, ? -> %3F, # -> %23, [ -> %5B, ] -> %5D, % -> %25.');
  }
  let parsed = null;
  try { parsed = new URL(uri); } catch { parsed = null; }
  if (!parsed) {
    fail('MONGODB_URI cannot be parsed as a URL. Common causes: an unencoded special character in the password (see encoding list above), a line break in the middle of the URI, or a missing @ between credentials and host. Re-copy the full string from Atlas on one line.');
  } else {
    uriShapeOk = atCount === 1;
    if (isAtlas && !parsed.username) { uriShapeOk = false; fail('MONGODB_URI has no database username. It should look like mongodb+srv://<user>:<password>@<cluster>.mongodb.net/teamflow?...'); }
    if (!isAtlas) uriShapeOk = true; // local MongoDB URIs legitimately have no credentials and no "@"
    const dbName = parsed.pathname.replace(/^\//, '');
    if (!dbName) {
      uriShapeOk = false;
      fail('MONGODB_URI has no database name. Add /teamflow right before the ?, e.g. ...mongodb.net/teamflow?retryWrites=true&w=majority — without it, seed writes to the wrong default database.');
    } else if (dbName !== 'teamflow') {
      warn(`Database name in MONGODB_URI is "${dbName}", not "teamflow". That still works, but use /teamflow to match the docs and demo data.`);
    } else {
      pass('Database name /teamflow is present');
    }
    if (parsed.password && /[#?/\[\]]/.test(decodeURIComponent(parsed.password))) {
      // URL parser accepted it, but raw specials in passwords break some drivers.
      warn('Your Atlas password appears to contain a special character. If seed reports an auth/parse error, URL-encode it (@ %40, : %3A, / %2F, ? %3F, # %23) or switch to a letters/numbers password in Atlas Database Access.');
    }
    if (uriShapeOk) pass(isAtlas ? 'Atlas (mongodb+srv://) URI shape looks correct' : 'Local MongoDB URI shape looks correct');
    if (!isAtlas && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')) {
      warn('MONGODB_URI points to local MongoDB. That is fine only if local MongoDB is running; if you use Atlas, paste the mongodb+srv:// URI instead.');
    }
  }
}

// --- JWT secrets ------------------------------------------------------------
console.log('\nJWT secrets (values hidden)');
for (const key of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET']) {
  const value = api[key] ?? '';
  if (value.length >= 32 && !value.startsWith('dev-') && !value.startsWith('change-me')) pass(`${key} is set (${value.length} chars)`);
  else fail(`${key} is missing, short, or a placeholder. Run npm run setup:env — it generates strong secrets without printing them. Do not paste secrets in chat.`);
}
if (api.JWT_ACCESS_SECRET && api.JWT_ACCESS_SECRET === api.JWT_REFRESH_SECRET) {
  fail('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET are identical. Run npm run setup:env to regenerate two different secrets.');
}

// --- Local URLs -------------------------------------------------------------
console.log('\nLocal URLs');
if ((api.CLIENT_URL ?? '').includes('localhost:5173')) pass('CLIENT_URL includes http://localhost:5173 (web dev server)');
else warn(`CLIENT_URL is "${api.CLIENT_URL ?? ''}". For local dev it should include http://localhost:5173, or login/CORS will fail in the browser.`);
if ((api.PORT ?? '4000') === '4000') pass('API PORT is 4000');
else warn(`API PORT is ${api.PORT}. The web env below must point at the same port.`);
if ((web.VITE_API_URL ?? '').endsWith('/api/v1')) pass('VITE_API_URL ends with /api/v1');
else fail('VITE_API_URL in apps/web/.env should be http://localhost:4000/api/v1 for local dev.');
if (web.VITE_SOCKET_URL) pass('VITE_SOCKET_URL is set');
else fail('VITE_SOCKET_URL in apps/web/.env should be http://localhost:4000 for local dev.');

// --- Optional real connection test ------------------------------------------
if (ping) {
  console.log('\nConnection test (--ping, writes nothing)');
  if (!uriShapeOk) {
    fail('Skipped: fix the URI shape failures above first, then re-run with --ping.');
  } else {
    try {
      const requireFromApi = createRequire(join(root, 'apps/api/package.json'));
      const mongoose = requireFromApi('mongoose');
      await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
      const dbName = mongoose.connection.name;
      pass(`Connected to MongoDB (database: ${dbName}). Atlas credentials and Network Access are correct.`);
      if (dbName !== 'teamflow') warn('Connected database is not "teamflow". Add /teamflow to the URI so seed and the API use the intended database.');
      await mongoose.disconnect();
    } catch (err) {
      const raw = String(err?.message ?? err).replace(/mongodb(\+srv)?:\/\/[^\s]+/g, '[URI hidden]');
      if (/bad auth|authentication failed/i.test(raw)) {
        fail('Atlas rejected the username/password (bad auth). Check Atlas -> Database Access: the user exists, and the password in the URI matches. If the password has special characters, URL-encode them or reset it to letters/numbers only.');
      } else if (/enotfound|querysrv|getaddrinfo|eai_again/i.test(raw)) {
        fail('Could not resolve the Atlas cluster hostname (DNS). Check the cluster host in the URI for typos, confirm you are online, and try again (a VPN/firewall can block DNS/SRV lookups).');
      } else if (/could not connect|serverselection|timed out|etimedout|econnrefused|connection.*closed/i.test(raw)) {
        fail(isAtlas
          ? 'Could not reach Atlas in 8s. Most likely: Atlas -> Network Access does not allow your current IP (click Add Current IP Address), the cluster is paused, or a VPN/firewall is blocking the connection. Fix Network Access first, wait ~1 minute, re-run.'
          : 'Could not reach local MongoDB in 8s. Start your local MongoDB or paste an Atlas mongodb+srv:// URI.');
      } else if (/invalid connection string|mongo parse|invalid scheme|must be a string/i.test(raw)) {
        fail('MongoDB could not parse the connection string. Re-copy it from Atlas (Connect -> Drivers) onto one line, replace <password>, and keep /teamflow before the ?.');
      } else {
        fail(`Connection failed: ${raw.split('\n')[0]}`);
      }
    }
  }
}

// --- Summary ----------------------------------------------------------------
console.log('\nSummary');
if (failures === 0) {
  console.log(ping
    ? 'All checks passed. Next: npm run seed, then npm run dev.'
    : 'Shape checks passed. Recommended: node scripts/check-env.mjs --ping (tests Atlas login + Network Access in ~8s), then npm run seed.');
  if (warnings > 0) console.log(`(${warnings} warning(s) above — read them, but they do not block seed.)`);
} else {
  console.log(`${failures} failure(s) to fix above, in order. Fix the first FAIL, save apps/api/.env (Ctrl+S), and re-run this check. Never paste your Atlas URI or password in chat — send only the FAIL line text if you need help.`);
}
process.exit(failures === 0 ? 0 : 1);
