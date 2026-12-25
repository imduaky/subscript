/**
 * Shared Multiplex (Sing-box `multiplex` / Mihomo `smux`) conversion & parsing module.
 *
 * Enforces official mutual exclusion: `max_streams` (`max-streams`) conflicts with
 * `max_connections` (`max-connections`) and `min_streams` (`min-streams`) in both Sing-box & Mihomo.
 */

export const MUX_PROTOCOLS = ['h2mux', 'smux', 'yamux'];

function parseMbpsNumeric(val) {
  if (typeof val === 'number') return val;
  const s = String(val || '').trim();
  if (!s) return 0;
  const m = s.match(/^(\d+(?:\.\d+)?)\s*(gbps|mbps|kbps|bps)?$/i);
  if (!m) return Number(s) || 0;
  const num = Number(m[1]);
  const unit = (m[2] || 'mbps').toLowerCase();
  if (unit === 'gbps') return Math.round(num * 1000);
  if (unit === 'kbps') return Math.max(1, Math.round(num / 1000));
  if (unit === 'bps') return Math.max(1, Math.round(num / 1_000_000));
  return Math.round(num);
}

export function buildSingBoxMux(mux) {
  if (!mux || !mux.enabled) return undefined;
  const out = { enabled: true };
  if (mux.protocol) out.protocol = mux.protocol;

  // Sing-box rejects setting max_streams alongside max_connections or min_streams
  const maxStreams = Number(mux.max_streams || 0);
  if (maxStreams > 0) {
    out.max_streams = maxStreams;
  } else {
    if (Number(mux.max_connections || 0) > 0) out.max_connections = Number(mux.max_connections);
    if (Number(mux.min_streams || 0) > 0) out.min_streams = Number(mux.min_streams);
  }

  if (mux.padding) out.padding = true;
  if (mux.brutal?.enabled) {
    const up = Number(mux.brutal.up_mbps || 0);
    const down = Number(mux.brutal.down_mbps || 0);
    if (up > 0 && down > 0) {
      out.brutal = { enabled: true, up_mbps: up, down_mbps: down };
    }
  }
  return out;
}

export function parseSingBoxMux(raw) {
  if (!raw || !raw.enabled) return undefined;
  const parsed = {
    enabled: true,
    protocol: raw.protocol || 'h2mux',
    padding: Boolean(raw.padding),
  };
  if (raw.max_streams) {
    parsed.max_streams = Number(raw.max_streams);
  } else {
    if (raw.max_connections !== undefined) parsed.max_connections = Number(raw.max_connections);
    if (raw.min_streams !== undefined) parsed.min_streams = Number(raw.min_streams);
  }
  if (raw.brutal?.enabled) {
    parsed.brutal = {
      enabled: true,
      up_mbps: Number(raw.brutal.up_mbps || 0),
      down_mbps: Number(raw.brutal.down_mbps || 0),
    };
  }
  return parsed;
}

export function buildMihomoSmux(mux) {
  if (!mux || !mux.enabled) return undefined;
  const out = { enabled: true };
  if (mux.protocol) out.protocol = mux.protocol;

  const maxStreams = Number(mux.max_streams || 0);
  if (maxStreams > 0) {
    out['max-streams'] = maxStreams;
  } else {
    if (Number(mux.max_connections || 0) > 0) out['max-connections'] = Number(mux.max_connections);
    if (Number(mux.min_streams || 0) > 0) out['min-streams'] = Number(mux.min_streams);
  }

  if (mux.padding) out.padding = true;
  if (mux.only_tcp) out['only-tcp'] = true;
  if (mux.statistic) out.statistic = true;
  if (mux.brutal?.enabled) {
    const up = Number(mux.brutal.up_mbps || 0);
    const down = Number(mux.brutal.down_mbps || 0);
    if (up > 0 && down > 0) {
      out['brutal-opts'] = { enabled: true, up, down };
    }
  }
  return out;
}

export function parseMihomoSmux(smux) {
  if (!smux || !smux.enabled) return undefined;
  const parsed = {
    enabled: true,
    ...(smux.protocol ? { protocol: smux.protocol } : {}),
    padding: Boolean(smux.padding),
  };
  if (smux['max-streams']) {
    parsed.max_streams = Number(smux['max-streams']);
  } else {
    if (smux['max-connections'] !== undefined) {
      parsed.max_connections = Number(smux['max-connections']);
    }
    if (smux['min-streams'] !== undefined) {
      parsed.min_streams = Number(smux['min-streams']);
    }
  }
  if (smux['only-tcp']) parsed.only_tcp = true;
  if (smux.statistic) parsed.statistic = true;
  if (smux['brutal-opts']?.enabled) {
    parsed.brutal = {
      enabled: true,
      up_mbps: parseMbpsNumeric(smux['brutal-opts'].up),
      down_mbps: parseMbpsNumeric(smux['brutal-opts'].down),
    };
  }
  return parsed;
}
