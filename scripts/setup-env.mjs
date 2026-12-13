// TeamFlow local env setup (cross-platform: Windows/macOS/Linux).
// Creates apps/api/.env and apps/web/.env from their .env.example files,
// generates strong JWT secrets when they are missing/short/placeholder,
// and prints the one manual step left: pasting your MongoDB Atlas URI.
// Secret values are never printed.
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const apiEnv = join(root, 'apps/api/.env');
const apiExample = join(root, 'apps/api/.env.example');
const webEnv = join(root, 'apps/web/.env');
const webExample = join(root, 'apps/web/.env.example');

function ensureEnvFile(target, example, label) {
  if (!existsSync(target)) {
    copyFileSync(example, target);
    console.log(`Created ${label} from .env.example`);
  } else {
    console.log(`Kept existing ${label}`);
  }
}

function getValue(text, key) {
  const match = text.match(new RegExp(`^${key}=(.*)$`, 'm'));
  return match ? match[1].trim() : '';
}

function setValue(text, key, value) {
  const line = `${key}=${value}`;
  return new RegExp(`^${key}=.*$`, 'm').test(text)
    ? text.replace(new RegExp(`^${key}=.*$`, 'm'), line)
    : `${text.trimEnd()}\n${line}\n`;
}

function needsSecret(value) {
  return (
    value.length < 32 ||
    value.startsWith('change-me') ||
    value.startsWith('dev-') ||
    value === 'secret'
  );
}

ensureEnvFile(apiEnv, apiExample, 'apps/api/.env');
ensureEnvFile(webEnv, webExample, 'apps/web/.env');

let text = readFileSync(apiEnv, 'utf8');
const access = getValue(text, 'JWT_ACCESS_SECRET');
const refresh = getValue(text, 'JWT_REFRESH_SECRET');

if (needsSecret(access) || needsSecret(refresh) || access === refresh) {
  text = setValue(text, 'JWT_ACCESS_SECRET', randomBytes(32).toString('hex'));
  text = setValue(text, 'JWT_REFRESH_SECRET', randomBytes(32).toString('hex'));
  writeFileSync(apiEnv, text);
  console.log('Generated strong JWT secrets (64 chars each, values not shown)');
} else {
  console.log('JWT secrets already look strong; left unchanged');
}

const mongoUri = getValue(text, 'MONGODB_URI');
console.log('');
if (mongoUri.includes('<password>') || mongoUri.includes('<db_password>')) {
  console.log('TODO (one manual step): open apps/api/.env and replace the <password> placeholder');
  console.log('in MONGODB_URI with your Atlas database user password. Keep /teamflow before the ?');
} else if (mongoUri.startsWith('mongodb://127.0.0.1') || mongoUri.startsWith('mongodb://localhost')) {
  console.log('TODO (one manual step): MONGODB_URI still points to local MongoDB.');
  console.log('If you use MongoDB Atlas, open apps/api/.env and paste your Atlas URI, shaped like:');
  console.log('  MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>.mongodb.net/teamflow?retryWrites=true&w=majority');
  console.log('Then save the file. (If you run local MongoDB instead, keep the local URI.)');
} else if (mongoUri.startsWith('mongodb+srv://')) {
  console.log('MONGODB_URI looks like an Atlas URI. Make sure the file is saved.');
} else {
  console.log('Check MONGODB_URI in apps/api/.env, then save the file.');
}

console.log('');
console.log('Next steps (from the repo root):');
console.log('  npm run seed   # creates Nova Studio demo data');
console.log('  npm run dev    # web http://localhost:5173, API http://localhost:4000/health');
