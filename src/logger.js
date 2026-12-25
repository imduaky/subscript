/**
 * Backend logger factory supporting:
 *   - SUBSCRIPT_LOGGER_FORMAT=console (default): human-readable formatted console output
 *   - SUBSCRIPT_LOGGER_FORMAT=json: structured JSON lines (Fastify/Pino default)
 */

import { Writable } from 'node:stream';

const LEVEL_LABELS = {
  10: { name: 'TRACE', color: '\x1b[90m' },
  20: { name: 'DEBUG', color: '\x1b[36m' },
  30: { name: 'INFO', color: '\x1b[32m' },
  40: { name: 'WARN', color: '\x1b[33m' },
  50: { name: 'ERROR', color: '\x1b[31m' },
  60: { name: 'FATAL', color: '\x1b[35m' },
};
const RESET = '\x1b[0m';

function createConsolePrettyStream(targetStream = process.stdout) {
  return new Writable({
    write(chunk, _encoding, callback) {
      const line = chunk.toString('utf8').trim();
      if (!line) {
        callback();
        return;
      }
      try {
        const obj = JSON.parse(line);
        const lvl = LEVEL_LABELS[obj.level] || { name: 'INFO', color: '\x1b[32m' };
        const ts = new Date(obj.time || Date.now()).toTimeString().slice(0, 8);
        const reqInfo = obj.req ? `${obj.req.method} ${obj.req.url}` : '';
        const resInfo = obj.res
          ? `${obj.res.statusCode}${obj.responseTime !== undefined ? ` (${Math.round(obj.responseTime)}ms)` : ''}`
          : '';
        const extra = [reqInfo, resInfo, obj.msg || ''].filter(Boolean).join(' ');
        const errPart = obj.err?.message ? ` | ${obj.err.message}` : '';
        targetStream.write(`${lvl.color}[${lvl.name} ${ts}]${RESET} ${extra}${errPart}\n`);
      } catch {
        targetStream.write(`${line}\n`);
      }
      callback();
    },
  });
}

/**
 * Build Fastify `logger` configuration based on `SUBSCRIPT_LOGGER_FORMAT`.
 *
 * @param {{ enabled?: boolean, format?: 'console' | 'json', level?: string, stream?: Writable }} options
 */
export function buildFastifyLoggerOption(options = {}) {
  if (options.enabled === false) return false;
  const format = String(
    options.format || process.env.SUBSCRIPT_LOGGER_FORMAT || 'console',
  )
    .trim()
    .toLowerCase();
  const level = options.level || process.env.SUBSCRIPT_LOGGER_LEVEL || 'info';

  if (format === 'json') {
    return options.stream ? { level, stream: options.stream } : { level };
  }
  return {
    level,
    stream: createConsolePrettyStream(options.stream || process.stdout),
  };
}
