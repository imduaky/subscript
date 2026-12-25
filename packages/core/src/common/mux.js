/**
 * Shared Multiplex (mux / smux) conversion & parsing module.
 */

export const MUX_PROTOCOLS = ['h2mux', 'smux', 'yamux'];

export function buildSingBoxMux(mux) {
  if (!mux || !mux.enabled) return undefined;
  const out = { enabled: true };
  if (mux.protocol) out.protocol = mux.protocol;
  if (mux.max_connections) out.max_connections = Number(mux.max_connections);
  if (mux.min_streams) out.min_streams = Number(mux.min_streams);
  if (mux.max_streams) out.max_streams = Number(mux.max_streams);
  if (mux.padding) out.padding = true;
  if (mux.brutal?.enabled) {
    out.brutal = {
      enabled: true,
      up_mbps: Number(mux.brutal.up_mbps || 0),
      down_mbps: Number(mux.brutal.down_mbps || 0),
    };
  }
  return out;
}

export function buildMihomoSmux(mux) {
  if (!mux || !mux.enabled) return undefined;
  const out = { enabled: true, protocol: mux.protocol || 'h2mux' };
  if (mux.max_connections) out['max-connections'] = Number(mux.max_connections);
  if (mux.min_streams) out['min-streams'] = Number(mux.min_streams);
  if (mux.max_streams) out['max-streams'] = Number(mux.max_streams);
  if (mux.padding) out.padding = true;
  return out;
}

export function parseMihomoSmux(smux) {
  if (!smux || !smux.enabled) return undefined;
  return {
    enabled: true,
    protocol: smux.protocol || 'h2mux',
    max_connections: smux['max-connections'],
    min_streams: smux['min-streams'],
    max_streams: smux['max-streams'],
    padding: Boolean(smux.padding),
  };
}
