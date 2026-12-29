/**
 * Local MMDB GeoIP lookup and optional background auto-update service.
 *
 * - Reads IPinfo Lite or MaxMind-compatible `.mmdb` databases via `mmdb-lib`.
 * - Falls back from configured `geoipMmdbPath` to bundled `geoipBundledMmdbPath`
 *   without crashing startup if neither file exists yet.
 * - Auto-updates are disabled by default unless `geoipMmdbUrl`, `ipinfoToken`,
 *   or `geoipAutoUpdate === true` is explicitly configured.
 */

import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { Reader } from 'mmdb-lib';
import { isPrivateOrReservedIp } from '../sandbox/ssrf.js';

export const DEFAULT_GEOIP_BRANCH_URL =
  'https://raw.githubusercontent.com/imduaky/subscript/mmdb-data/ipinfo_lite.mmdb';

const MAX_MMDB_BYTES = 100 * 1024 * 1024; // 100 MiB
const DOWNLOAD_TIMEOUT_MS = 60_000;
const MAX_REDIRECTS = 5;
const DEFAULT_UPDATE_INTERVAL_MS = 86_400_000; // 24 hours
const MIN_UPDATE_INTERVAL_MS = 60_000;

async function downloadBinaryWithLimit(rawUrl, { fetchImpl = fetch, timeoutMs = DOWNLOAD_TIMEOUT_MS, maxBytes = MAX_MMDB_BYTES } = {}) {
  let currentUrl = rawUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
      });

      if (res.status >= 300 && res.status < 400 && res.headers?.get?.('location')) {
        try {
          await res.body?.cancel?.();
        } catch {
          // ignore
        }
        if (hop === MAX_REDIRECTS) {
          throw new Error('GeoIP download exceeded maximum HTTP redirects');
        }
        currentUrl = new URL(res.headers.get('location'), currentUrl).toString();
        continue;
      }

      if (!res.ok) {
        throw new Error(`GeoIP download failed with HTTP ${res.status}`);
      }

      if (!res.body || typeof res.body.getReader !== 'function') {
        const arrayBuf = await res.arrayBuffer();
        if (arrayBuf.byteLength > maxBytes) {
          throw new Error(`GeoIP MMDB exceeds maximum size of ${maxBytes} bytes`);
        }
        return Buffer.from(arrayBuf);
      }

      const reader = res.body.getReader();
      const chunks = [];
      let total = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > maxBytes) {
            try {
              await reader.cancel();
            } catch {
              // ignore
            }
            controller.abort();
            throw new Error(`GeoIP MMDB exceeds maximum size of ${maxBytes} bytes`);
          }
          chunks.push(Buffer.from(value));
        }
      } finally {
        try {
          reader.releaseLock();
        } catch {
          // ignore
        }
      }

      return Buffer.concat(chunks, total);
    } catch (err) {
      if (err?.name === 'AbortError') {
        throw new Error(`GeoIP download timed out after ${timeoutMs}ms`);
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error('GeoIP download failed');
}

function resolveDownloadPolicy(config) {
  const explicitUrl = typeof config.geoipMmdbUrl === 'string' ? config.geoipMmdbUrl.trim() : '';
  if (explicitUrl) {
    return { autoUpdateEnabled: true, downloadUrl: explicitUrl };
  }

  const token = typeof config.ipinfoToken === 'string' ? config.ipinfoToken.trim() : '';
  if (token) {
    return {
      autoUpdateEnabled: true,
      downloadUrl: `https://ipinfo.io/data/ipinfo_lite.mmdb?token=${encodeURIComponent(token)}`,
    };
  }

  if (config.geoipAutoUpdate === true) {
    return { autoUpdateEnabled: true, downloadUrl: DEFAULT_GEOIP_BRANCH_URL };
  }

  return { autoUpdateEnabled: false, downloadUrl: '' };
}

function cleanIpInput(ip) {
  let cleaned = String(ip || '').trim();
  if (!cleaned) return '';
  if (cleaned.toLowerCase().startsWith('::ffff:')) {
    const mapped = cleaned.slice(7);
    if (net.isIPv4(mapped)) {
      cleaned = mapped;
    }
  }
  return cleaned;
}

/**
 * Create the GeoIP MMDB service instance.
 */
export function createGeoIpService(config = {}, logger = null) {
  const mmdbPath = path.resolve(config.geoipMmdbPath || './data/ipinfo_lite.mmdb');
  const bundledPath = path.resolve(config.geoipBundledMmdbPath || './assets/ipinfo_lite.mmdb');
  const { autoUpdateEnabled, downloadUrl } = resolveDownloadPolicy(config);

  const rawInterval = Number(config.geoipUpdateIntervalMs);
  const updateIntervalMs = Math.max(
    MIN_UPDATE_INTERVAL_MS,
    Number.isFinite(rawInterval) && rawInterval > 0 ? rawInterval : DEFAULT_UPDATE_INTERVAL_MS,
  );

  let reader = null;
  let activePath = null;
  let loadedAt = null;
  let lastUpdatedAt = null;
  let lastError = null;
  let timer = null;
  let inFlightUpdate = null;

  function loadFromDisk() {
    const candidates = mmdbPath === bundledPath ? [mmdbPath] : [mmdbPath, bundledPath];
    for (const candidate of candidates) {
      try {
        if (!fs.existsSync(candidate)) continue;
        const buf = fs.readFileSync(candidate);
        const nextReader = new Reader(buf);
        reader = nextReader;
        activePath = candidate;
        loadedAt = new Date().toISOString();
        return true;
      } catch (err) {
        lastError = `Failed to load GeoIP MMDB at ${candidate}: ${err.message}`;
        logger?.warn?.({ path: candidate, err: err.message }, 'Failed to load GeoIP MMDB');
      }
    }
    return false;
  }

  function lookup(ip) {
    if (!reader) return null;
    const cleaned = cleanIpInput(ip);
    if (!cleaned || !net.isIP(cleaned) || isPrivateOrReservedIp(cleaned)) {
      return null;
    }

    let raw;
    try {
      raw = reader.get(cleaned);
    } catch {
      return null;
    }
    if (!raw || typeof raw !== 'object') {
      return null;
    }

    const countryCode = String(raw.country_code || raw.country?.iso_code || '').toUpperCase();
    const country =
      raw.country_name ||
      (typeof raw.country === 'string' ? raw.country : raw.country?.names?.en) ||
      '';
    const continentCode = String(raw.continent_code || raw.continent?.code || '').toUpperCase();
    const continent =
      raw.continent_name ||
      (typeof raw.continent === 'string' ? raw.continent : raw.continent?.names?.en) ||
      '';
    const asn =
      raw.asn ||
      (raw.autonomous_system_number ? `AS${raw.autonomous_system_number}` : '');
    const asName = raw.as_name || raw.autonomous_system_organization || '';
    const asDomain = raw.as_domain || '';

    if (!countryCode && !country && !continentCode && !continent && !asn && !asName && !asDomain) {
      return null;
    }

    return {
      ip: cleaned,
      countryCode,
      country,
      continentCode,
      continent,
      asn,
      asName,
      asDomain,
    };
  }

  function country(ip) {
    return lookup(ip)?.countryCode || null;
  }

  async function updateNow({ fetchImpl } = {}) {
    if (!downloadUrl) {
      throw new Error('GeoIP auto-update URL is not configured');
    }
    if (inFlightUpdate) {
      return inFlightUpdate;
    }

    const tmpPath = `${mmdbPath}.tmp`;
    inFlightUpdate = (async () => {
      try {
        const buf = await downloadBinaryWithLimit(downloadUrl, {
          fetchImpl: fetchImpl || fetch,
          timeoutMs: DOWNLOAD_TIMEOUT_MS,
          maxBytes: MAX_MMDB_BYTES,
        });

        // Validate MMDB integrity completely before touching disk
        let nextReader;
        try {
          nextReader = new Reader(buf);
        } catch (parseErr) {
          throw new Error(`Invalid MMDB database: ${parseErr?.message || parseErr}`);
        }

        fs.mkdirSync(path.dirname(mmdbPath), { recursive: true });
        fs.writeFileSync(tmpPath, buf);
        fs.renameSync(tmpPath, mmdbPath);

        const nowIso = new Date().toISOString();
        reader = nextReader;
        activePath = mmdbPath;
        loadedAt = nowIso;
        lastUpdatedAt = nowIso;
        lastError = null;

        return {
          updated: true,
          path: mmdbPath,
          bytes: buf.length,
        };
      } catch (err) {
        lastError = String(err?.message || err);
        try {
          if (fs.existsSync(tmpPath)) {
            fs.unlinkSync(tmpPath);
          }
        } catch {
          // ignore cleanup failure
        }
        throw err;
      } finally {
        inFlightUpdate = null;
      }
    })();

    return inFlightUpdate;
  }

  function start() {
    if (!autoUpdateEnabled || timer) return;

    timer = setInterval(() => {
      updateNow().catch((err) => {
        logger?.warn?.({ err: err.message }, 'Scheduled GeoIP MMDB update failed');
      });
    }, updateIntervalMs);
    timer.unref?.();

    if (!fs.existsSync(mmdbPath)) {
      updateNow().catch((err) => {
        logger?.warn?.({ err: err.message }, 'Initial background GeoIP MMDB fetch failed');
      });
    }
  }

  function stop() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  function status() {
    return {
      loaded: Boolean(reader),
      activePath,
      loadedAt,
      autoUpdateEnabled,
      lastUpdatedAt,
      lastError,
    };
  }

  // Attempt initial load without throwing if files are absent
  loadFromDisk();

  return {
    loadFromDisk,
    lookup,
    country,
    updateNow,
    start,
    stop,
    status,
  };
}
