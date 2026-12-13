import pino from 'pino';
import { env } from '../config/env.js';

/*
 * Dev terminal stays readable: one short line per request
 * (e.g. "12:01:03 INFO GET /api/v1/... 200 12ms") instead of pino-http's
 * full req/res JSON dump. Production keeps structured JSON for log
 * aggregators. Bodies, headers, cookies and tokens are never logged.
 * Set LOG_LEVEL=warn to silence routine request lines entirely.
 * No pino-pretty dependency: a tiny dev-only stream formats the line.
 */
export const isDev = env.NODE_ENV === 'development';
const devStream = {
  write(chunk: string) {
    try {
      const o = JSON.parse(chunk) as { level?: number; time?: number; msg?: string };
      const label = o.level && o.level >= 50 ? 'ERROR' : o.level && o.level >= 40 ? 'WARN' : 'INFO';
      const time = o.time ? new Date(o.time).toTimeString().slice(0, 8) : '';
      process.stdout.write(`${time} ${label} ${o.msg ?? ''}\n`);
    } catch {
      process.stdout.write(chunk);
    }
  },
};
export const logger = pino(
  {
    level: env.LOG_LEVEL ?? (env.NODE_ENV === 'test' ? 'silent' : 'info'),
    redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
  },
  isDev ? devStream : undefined,
);
