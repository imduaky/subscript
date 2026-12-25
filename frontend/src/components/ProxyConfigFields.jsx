import React, { useState, useEffect } from 'react';
import {
  Box,
  FormControl,
  FormControlLabel,
  Grid,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import { NO_PM_SLOT_PROPS } from '../utils/uiHelpers.js';
import PasswordHoverField from './PasswordHoverField.jsx';

const PROXY_PROTOCOLS = [
  { id: 'http', label: 'HTTP', defaultPort: '8080', supportsPath: true },
  { id: 'https', label: 'HTTPS', defaultPort: '443', supportsPath: true },
  { id: 'socks5', label: 'SOCKS5', defaultPort: '1080', supportsPath: false },
  { id: 'socks5h', label: 'SOCKS5h', defaultPort: '1080', supportsPath: false },
  { id: 'socks4', label: 'SOCKS4', defaultPort: '1080', supportsPath: false },
  { id: 'socks4a', label: 'SOCKS4a', defaultPort: '1080', supportsPath: false },
];

export function parseProxyUrlToFields(rawUrl) {
  const cleaned = String(rawUrl || '').trim();
  if (!cleaned) {
    return {
      enabled: false,
      protocol: 'http',
      host: '',
      port: '8080',
      path: '',
      username: '',
      password: '',
    };
  }
  try {
    const parsed = new URL(cleaned);
    const proto = parsed.protocol.replace(/:$/, '').toLowerCase();
    const validProto = PROXY_PROTOCOLS.some((p) => p.id === proto)
      ? proto
      : proto === 'socks'
        ? 'socks5'
        : 'http';
    const spec = PROXY_PROTOCOLS.find((p) => p.id === validProto);
    // Preserve explicit standard ports like `:80` on http:// (WHATWG URL strips default ports from parsed.port)
    const explicitPortMatch = cleaned.match(
      /^[a-z0-9+.-]+:\/\/(?:[^/@]*@)?(?:\[[^\]]+\]|[^:/?#]+):(\d+)/i,
    );
    const resolvedPort = parsed.port || explicitPortMatch?.[1] || spec?.defaultPort || '8080';
    return {
      enabled: true,
      protocol: validProto,
      host: parsed.hostname.replace(/^\[|\]$/g, ''),
      port: resolvedPort,
      path: parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : '',
      username: parsed.username ? decodeURIComponent(parsed.username) : '',
      password: parsed.password ? decodeURIComponent(parsed.password) : '',
    };
  } catch {
    return {
      enabled: true,
      protocol: 'http',
      host: cleaned,
      port: '8080',
      path: '',
      username: '',
      password: '',
    };
  }
}

export function serializeProxyFieldsToUrl(fields) {
  if (!fields?.enabled) return '';
  const host = String(fields.host || '').trim();
  if (!host) return '';
  const proto = fields.protocol || 'http';
  const spec = PROXY_PROTOCOLS.find((p) => p.id === proto);
  const port = String(fields.port || spec?.defaultPort || '').trim();
  const formattedHost = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;

  let authPart = '';
  const user = String(fields.username || '');
  const pass = String(fields.password || '');
  if (user || pass) {
    authPart = `${encodeURIComponent(user)}${pass ? `:${encodeURIComponent(pass)}` : ''}@`;
  }

  let pathPart = '';
  if (spec?.supportsPath && fields.path && String(fields.path).trim()) {
    const p = String(fields.path).trim();
    pathPart = p.startsWith('/') ? p : `/${p}`;
  }

  return `${proto}://${authPart}${formattedHost}${port ? `:${port}` : ''}${pathPart}`;
}

/**
 * Structured HTTP / SOCKS proxy input fields (protocol, host, port, optional path, username, password).
 */
export default function ProxyConfigFields({ value = '', onChange }) {
  const { t } = useTranslation();
  const [fields, setFields] = useState(() => parseProxyUrlToFields(value));

  useEffect(() => {
    const serialized = serializeProxyFieldsToUrl(fields);
    if (String(value || '').trim() !== serialized) {
      setFields(parseProxyUrlToFields(value));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const update = (patch) => {
    const next = { ...fields, ...patch };
    setFields(next);
    onChange?.(serializeProxyFieldsToUrl(next));
  };

  const activeSpec = PROXY_PROTOCOLS.find((p) => p.id === fields.protocol) || PROXY_PROTOCOLS[0];

  return (
    <Box>
      <Stack direction="row" spacing={1.5} alignItems="center" sx={{ mb: fields.enabled ? 1.25 : 0 }}>
        <Typography variant="subtitle2" fontWeight={600}>
          {t('sources.proxySection')}
        </Typography>
        <FormControlLabel
          control={
            <Switch
              size="small"
              checked={fields.enabled}
              onChange={(e) => {
                const checked = e.target.checked;
                update({ enabled: checked });
              }}
            />
          }
          label={<Typography variant="caption">{t('common.enabled')}</Typography>}
          sx={{ m: 0 }}
        />
      </Stack>

      {fields.enabled && (
        <Grid container spacing={1.25}>
          <Grid size={{ xs: 12, sm: 3 }}>
            <FormControl fullWidth size="small" required>
              <InputLabel>{t('sources.proxyProtocol')}</InputLabel>
              <Select
                label={t('sources.proxyProtocol')}
                value={fields.protocol}
                onChange={(e) => {
                  const nextProto = e.target.value;
                  const nextSpec = PROXY_PROTOCOLS.find((p) => p.id === nextProto);
                  const oldDefault = activeSpec?.defaultPort;
                  const nextPort =
                    !fields.port || fields.port === oldDefault
                      ? nextSpec?.defaultPort || fields.port
                      : fields.port;
                  update({ protocol: nextProto, port: nextPort });
                }}
              >
                {PROXY_PROTOCOLS.map((p) => (
                  <MenuItem key={p.id} value={p.id}>
                    {p.label}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </Grid>
          <Grid size={{ xs: 8, sm: activeSpec.supportsPath ? 4 : 6 }}>
            <TextField
              label={t('sources.proxyHost')}
              size="small"
              fullWidth
              required
              slotProps={NO_PM_SLOT_PROPS}
              value={fields.host}
              onChange={(e) => update({ host: e.target.value })}
            />
          </Grid>
          <Grid size={{ xs: 4, sm: activeSpec.supportsPath ? 2 : 3 }}>
            <TextField
              label={t('sources.proxyPort')}
              type="number"
              size="small"
              fullWidth
              required
              slotProps={{ htmlInput: { min: 1, max: 65535, ...NO_PM_SLOT_PROPS.htmlInput } }}
              value={fields.port}
              onChange={(e) => update({ port: e.target.value })}
            />
          </Grid>
          {activeSpec.supportsPath && (
            <Grid size={{ xs: 12, sm: 3 }}>
              <TextField
                label={t('sources.proxyPath')}
                size="small"
                fullWidth
                slotProps={NO_PM_SLOT_PROPS}
                value={fields.path}
                onChange={(e) => update({ path: e.target.value })}
              />
            </Grid>
          )}
          <Grid size={{ xs: 12, sm: 6 }}>
            <TextField
              label={t('sources.proxyUsername')}
              size="small"
              fullWidth
              slotProps={NO_PM_SLOT_PROPS}
              value={fields.username}
              onChange={(e) => update({ username: e.target.value })}
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6 }}>
            <PasswordHoverField
              label={t('sources.proxyPassword')}
              size="small"
              fullWidth
              value={fields.password}
              onChange={(e) => update({ password: e.target.value })}
            />
          </Grid>
        </Grid>
      )}
    </Box>
  );
}
