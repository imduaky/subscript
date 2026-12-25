/**
 * Background scheduler & fetch orchestrator for upstream Subscription Sources (`subscription_sources`).
 *
 * - Periodically checks sources configured in `auto` mode whose `auto_interval_sec` has elapsed.
 * - Fetches upstream content directly or via the source's HTTP/SOCKS proxy (honoring Owner vs User
 *   SSRF proxy policy).
 * - Preserves the full HTTP response metadata (`status`, `statusText`, `ok`, `url`, `headers`)
 *   so request-time subscribe scripts can inspect headers such as `subscription-userinfo`.
 * - Auto-detects and pins `format` on first successful fetch when unset (skipping re-detection once pinned).
 * - Clears any cached parsed-node entries for the source whenever new content arrives.
 */

import crypto from 'node:crypto';
import { detectSubscriptionFormat } from '@subscript/core';
import { fetchSubscriptionText } from '../sandbox/proxyFetch.js';

const inFlightSourceIds = new Set();

export function hashSubscriptionContent(text) {
  return crypto.createHash('sha256').update(String(text || ''), 'utf8').digest('hex').slice(0, 16);
}

/**
 * Fetch a single subscription source record by ID, persist raw content + response metadata,
 * auto-detect & pin format if unset, and invalidate its script execution cache.
 */
export async function refreshSubscriptionSource(db, config, sourceId, options = {}) {
  if (inFlightSourceIds.has(sourceId)) {
    throw new Error('Subscription source refresh is already in progress');
  }
  const row = db.raw.prepare(`SELECT * FROM subscription_sources WHERE id = ?`).get(sourceId);
  if (!row) {
    throw new Error('Subscription source not found');
  }

  const source = db.hydrateSubscriptionSource(row, { includeSecrets: true });
  if (!source.url) {
    throw new Error('Subscription source has no URL configured');
  }

  const ownerIsAdmin = source.ownerId === null || db.isUserOwner(source.ownerId);
  const allowPrivateProxy = Boolean(ownerIsAdmin || config.allowUserPrivateProxy);
  const fetcher = options.fetchImpl || fetchSubscriptionText;

  inFlightSourceIds.add(sourceId);
  const now = Date.now();
  try {
    const res = await fetcher(source.url, {
      proxyUrl: source.proxyUrl,
      allowPrivateProxy,
      allowPrivateTarget: Boolean(options.allowPrivateTarget),
      userAgent: source.userAgent || '',
      headers: source.headers || {},
      timeoutMs: options.timeoutMs || 25000,
    });

    if (!res.ok) {
      const errMsg = `Upstream returned HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ''}`;
      db.raw
        .prepare(
          `UPDATE subscription_sources
           SET last_fetched_at = ?, last_fetch_status = 'error', last_fetch_error = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(now, errMsg, now, sourceId);
      throw new Error(errMsg);
    }

    // Re-read the latest DB row immediately before persisting so concurrent edits to URL/proxy/headers/format
    // made while the network fetch was in flight are never clobbered.
    const latestRow = db.raw.prepare(`SELECT * FROM subscription_sources WHERE id = ?`).get(sourceId);
    if (!latestRow) {
      throw new Error('Subscription source was deleted during refresh');
    }
    const latestSource = db.hydrateSubscriptionSource(latestRow, { includeSecrets: true });

    const fetchResponse = {
      status: res.status,
      statusText: res.statusText || '',
      ok: Boolean(res.ok),
      url: res.url || source.url,
      headers: res.headers || {},
      fetchedAt: now,
    };

    // Pin format once auto-detected; skip detection if format is already pinned (unless redetect requested)
    let nextFormat = latestSource.format || '';
    if (!nextFormat || options.redetectFormat) {
      const detected = detectSubscriptionFormat(res.text);
      if (detected) nextFormat = detected;
    }

    const contentHash = hashSubscriptionContent(res.text);
    const nextPayload = {
      url: latestSource.url,
      proxyUrl: latestSource.proxyUrl || '',
      headers: latestSource.headers || {},
      rawContent: res.text,
      fetchResponse,
    };

    db.raw
      .prepare(
        `UPDATE subscription_sources
         SET format = ?, content_hash = ?, last_fetched_at = ?, last_fetch_status = 'ok',
             last_fetch_error = '', content_updated_at = ?, encrypted_payload = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        nextFormat,
        contentHash,
        now,
        now,
        db.encryption.encryptJson(nextPayload),
        now,
        sourceId,
      );

    db.clearSubscriptionSourceCache(sourceId);

    const updated = db.raw.prepare(`SELECT * FROM subscription_sources WHERE id = ?`).get(sourceId);
    return {
      source: db.hydrateSubscriptionSource(updated, { includeSecrets: true }),
      formatDetected: Boolean(nextFormat),
      needsManualFormat: !nextFormat,
    };
  } catch (err) {
    // Record failure timestamp/error if not already recorded above
    const cur = db.raw
      .prepare(`SELECT last_fetch_status, last_fetched_at FROM subscription_sources WHERE id = ?`)
      .get(sourceId);
    if (cur && cur.last_fetched_at !== now) {
      db.raw
        .prepare(
          `UPDATE subscription_sources
           SET last_fetched_at = ?, last_fetch_status = 'error', last_fetch_error = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(now, String(err?.message || err), now, sourceId);
    }
    throw err;
  } finally {
    inFlightSourceIds.delete(sourceId);
  }
}

/**
 * Create a lightweight background scheduler for `mode = 'auto'` subscription sources.
 */
export function createSubscriptionScheduler(db, config, logger = null) {
  let timer = null;
  let runningTick = false;
  let stopped = false;
  let activeTickPromise = null;

  const tick = async (options = {}) => {
    if (stopped || runningTick) return { checked: 0, refreshed: 0, failed: 0 };
    runningTick = true;

    const run = (async () => {
      let checked = 0;
      let refreshed = 0;
      let failed = 0;

      try {
        const now = Date.now();
        const rows = db.raw
          .prepare(
            `SELECT id, name, auto_interval_sec, last_fetched_at
             FROM subscription_sources
             WHERE mode = 'auto'`,
          )
          .all();

        for (const row of rows) {
          if (stopped) break;
          checked += 1;
          const rawInterval = Number(row.auto_interval_sec || 3600);
          const intervalMs = Math.max(60, Number.isFinite(rawInterval) ? rawInterval : 3600) * 1000;
          const lastAt = Number(row.last_fetched_at || 0);
          if (!options.force && lastAt > 0 && now - lastAt < intervalMs) {
            continue;
          }
          try {
            await refreshSubscriptionSource(db, config, row.id, options);
            refreshed += 1;
          } catch (err) {
            failed += 1;
            if (logger && typeof logger.warn === 'function') {
              logger.warn({ sourceId: row.id, name: row.name, err: err.message }, 'Auto-pull subscription failed');
            }
          }
        }
      } finally {
        runningTick = false;
        activeTickPromise = null;
      }

      return { checked, refreshed, failed };
    })();

    activeTickPromise = run;
    return run;
  };

  const rawIntervalMs = Number(config.subscriptionSchedulerIntervalMs ?? 30000);
  const intervalMs = Number.isFinite(rawIntervalMs) ? rawIntervalMs : 30000;

  return {
    start() {
      stopped = false;
      if (timer || intervalMs <= 0) return;
      timer = setInterval(() => {
        tick().catch(() => {});
      }, Math.max(5000, intervalMs));
      if (typeof timer.unref === 'function') {
        timer.unref();
      }
    },
    async stop() {
      stopped = true;
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
      if (activeTickPromise) {
        await activeTickPromise.catch(() => {});
      }
    },
    tick,
  };
}
