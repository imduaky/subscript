import React, { useState, useEffect, useMemo } from 'react';
import {
  Autocomplete,
  Box,
  Chip,
  FormControl,
  Grid,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import {
  getPlatformVersions,
  compareVersions,
  parseMihomoUa,
  parseSingBoxUa,
} from '@subscript/core';
import { NO_PM_SLOT_PROPS } from '../utils/uiHelpers.js';

const SINGBOX_CLIENTS = [
  { code: 'SFM', label: 'SFM (macOS)' },
  { code: 'SFI', label: 'SFI (iOS)' },
  { code: 'SFA', label: 'SFA (Android)' },
  { code: 'SFT', label: 'SFT (tvOS)' },
  { code: 'SFW', label: 'SFW (Windows)' },
  { code: 'SFL', label: 'SFL (Linux)' },
  { code: 'SFD', label: 'SFD (Daemon)' },
];

const UA_LANGUAGES = ['zh-Hans-CN', 'zh-Hant-TW', 'en-US', 'ru-RU', 'fa-IR'];
const FLCLASH_PLATFORMS = [
  { value: 'android', label: 'Android' },
  { value: 'windows', label: 'Windows' },
  { value: 'macos', label: 'macOS' },
  { value: 'linux', label: 'Linux' },
];

const SINGBOX_VERSIONS = getPlatformVersions('sing-box', 'all');
const MIHOMO_VERSIONS = getPlatformVersions('mihomo', 'stable');

export function parseUaToState(rawUa) {
  const raw = String(rawUa || '').trim();
  if (!raw) {
    return {
      preset: 'default',
      version: '',
      sbClient: 'SFM',
      sbLanguage: 'zh-Hans-CN',
      sbDetail: '',
      flPlatform: 'android',
      customUa: '',
    };
  }

  const sb = parseSingBoxUa(raw);
  if (sb.matched) {
    if (sb.client === 'sing-box') {
      return {
        preset: 'sing-box-core',
        version: sb.version.full || SINGBOX_VERSIONS[0],
        sbClient: 'SFM',
        sbLanguage: 'zh-Hans-CN',
        sbDetail: '',
        flPlatform: 'android',
        customUa: raw,
      };
    }
    const ver = sb.version.full || SINGBOX_VERSIONS[0];
    const isLegacyDefaultBuild =
      compareVersions(ver, '1.14.0') < 0 && (sb.build === '1' || sb.build === 'Build 1');
    return {
      preset: 'sing-box-official',
      version: ver,
      sbClient: sb.client || 'SFM',
      sbLanguage: sb.language || 'zh-Hans-CN',
      sbDetail: isLegacyDefaultBuild ? '' : sb.build || '',
      flPlatform: 'android',
      customUa: raw,
    };
  }

  const mh = parseMihomoUa(raw);
  if (mh.matched) {
    if (mh.isFlClash) {
      return {
        preset: 'flclash',
        version: mh.version.full || '0.8.80',
        sbClient: 'SFM',
        sbLanguage: 'zh-Hans-CN',
        sbDetail: '',
        flPlatform: mh.platform && mh.platform !== 'unknown' ? mh.platform : 'android',
        customUa: raw,
      };
    }
    if (mh.isClashVergeRev) {
      return {
        preset: 'clash-verge',
        version: mh.version.full || '2.4.0',
        sbClient: 'SFM',
        sbLanguage: 'zh-Hans-CN',
        sbDetail: '',
        flPlatform: 'android',
        customUa: raw,
      };
    }
    return {
      preset: 'mihomo-core',
      version: mh.version.full || MIHOMO_VERSIONS[0],
      sbClient: 'SFM',
      sbLanguage: 'zh-Hans-CN',
      sbDetail: '',
      flPlatform: 'android',
      customUa: raw,
    };
  }

  return {
    preset: 'custom',
    version: '',
    sbClient: 'SFM',
    sbLanguage: 'zh-Hans-CN',
    sbDetail: '',
    flPlatform: 'android',
    customUa: raw,
  };
}

export function composeUaFromState(state) {
  if (!state || state.preset === 'default') return '';
  const ver = String(state.version || '').trim().replace(/^v/i, '');

  if (state.preset === 'mihomo-core') {
    return `mihomo/v${ver || MIHOMO_VERSIONS[0]}`;
  }
  if (state.preset === 'clash-verge') {
    return `clash-verge/v${ver || '2.4.0'}`;
  }
  if (state.preset === 'flclash') {
    const plat = state.flPlatform || 'android';
    return `FlClash/v${ver || '0.8.80'} clash-verge Platform/${plat}`;
  }
  if (state.preset === 'sing-box-core') {
    return `sing-box/${ver || SINGBOX_VERSIONS[0]}`;
  }
  if (state.preset === 'sing-box-official') {
    const client = state.sbClient || 'SFM';
    const coreVer = ver || SINGBOX_VERSIONS[0];
    const lang = String(state.sbLanguage || 'zh-Hans-CN').trim() || 'zh-Hans-CN';
    const detail = String(state.sbDetail || '').trim();
    const isLegacy = compareVersions(coreVer, '1.14.0') < 0;
    if (detail) {
      return `${client}/${coreVer} (${detail}; sing-box ${coreVer}; language ${lang})`;
    }
    if (isLegacy) {
      return `${client}/${coreVer} (Build 1; sing-box ${coreVer}; language ${lang})`;
    }
    return `${client} (sing-box ${coreVer}; language ${lang})`;
  }
  return String(state.customUa || '').trim();
}

/**
 * Structured User-Agent builder allowing users to configure client type, version,
 * platform/client code, language, and extra build/device details instead of raw hardcoded strings.
 */
export default function UserAgentBuilder({ value = '', onChange, title, compact = false }) {
  const { t } = useTranslation();
  const [state, setState] = useState(() => parseUaToState(value));

  useEffect(() => {
    const composed = composeUaFromState(state);
    if (String(value || '').trim() !== composed) {
      setState(parseUaToState(value));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const update = (patch) => {
    const next = { ...state, ...patch };
    setState(next);
    onChange?.(composeUaFromState(next));
  };

  const handlePresetChange = (nextPreset) => {
    let defaultVer = state.version;
    if (nextPreset === 'mihomo-core') defaultVer = MIHOMO_VERSIONS[0];
    else if (nextPreset === 'clash-verge') defaultVer = '2.4.0';
    else if (nextPreset === 'flclash') defaultVer = '0.8.80';
    else if (nextPreset === 'sing-box-core' || nextPreset === 'sing-box-official') {
      defaultVer = SINGBOX_VERSIONS[0];
    }
    update({ preset: nextPreset, version: defaultVer });
  };

  const versionOptions = useMemo(() => {
    if (state.preset === 'mihomo-core') return MIHOMO_VERSIONS;
    if (state.preset === 'sing-box-core' || state.preset === 'sing-box-official') {
      return SINGBOX_VERSIONS;
    }
    if (state.preset === 'clash-verge') return ['2.4.0', '2.3.1', '2.2.3', '2.1.2'];
    if (state.preset === 'flclash') return ['0.8.85', '0.8.80', '0.8.72'];
    return [];
  }, [state.preset]);

  const generatedUa = useMemo(() => composeUaFromState(state), [state]);

  return (
    <Box>
      <Stack
        direction="row"
        justifyContent="space-between"
        alignItems="center"
        flexWrap="wrap"
        gap={1}
        sx={{ mb: 1 }}
      >
        <Typography variant="subtitle2" fontWeight={600}>
          {title || t('sources.fetchUserAgent')}
        </Typography>
        {generatedUa && (
          <Chip
            size="small"
            variant="outlined"
            label={generatedUa}
            sx={{
              height: 22,
              maxWidth: compact ? 260 : 420,
              fontFamily: 'monospace',
              fontSize: 11,
            }}
          />
        )}
      </Stack>

      <Grid container spacing={1.25}>
        <Grid size={{ xs: 12, sm: state.preset === 'default' ? 12 : 4 }}>
          <FormControl fullWidth size="small">
            <InputLabel>{t('sources.uaClient')}</InputLabel>
            <Select
              label={t('sources.uaClient')}
              value={state.preset}
              onChange={(e) => handlePresetChange(e.target.value)}
            >
              <MenuItem value="default">{t('common.defaultOption')}</MenuItem>
              <MenuItem value="mihomo-core">Mihomo</MenuItem>
              <MenuItem value="clash-verge">Clash Verge Rev</MenuItem>
              <MenuItem value="flclash">FlClash</MenuItem>
              <MenuItem value="sing-box-official">Sing-box (SFM / SFI / SFA...)</MenuItem>
              <MenuItem value="sing-box-core">Sing-box Core</MenuItem>
              <MenuItem value="custom">{t('sources.uaCustom')}</MenuItem>
            </Select>
          </FormControl>
        </Grid>

        {state.preset === 'custom' && (
          <Grid size={{ xs: 12, sm: 8 }}>
            <TextField
              label={t('sources.customUserAgent')}
              size="small"
              fullWidth
              slotProps={NO_PM_SLOT_PROPS}
              value={state.customUa}
              onChange={(e) => update({ customUa: e.target.value })}
            />
          </Grid>
        )}

        {state.preset !== 'default' && state.preset !== 'custom' && (
          <Grid size={{ xs: 12, sm: state.preset === 'sing-box-official' || state.preset === 'flclash' ? 4 : 8 }}>
            <Autocomplete
              freeSolo
              size="small"
              options={versionOptions}
              value={state.version}
              onChange={(_, val) => update({ version: val ?? '' })}
              onInputChange={(_, val, reason) => {
                if (reason === 'input' || reason === 'clear') {
                  update({ version: val });
                }
              }}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label={t('sources.uaVersion')}
                  slotProps={{
                    ...params.slotProps,
                    htmlInput: { ...params.inputProps, ...NO_PM_SLOT_PROPS.htmlInput },
                  }}
                />
              )}
            />
          </Grid>
        )}

        {state.preset === 'flclash' && (
          <Grid size={{ xs: 12, sm: 4 }}>
            <FormControl fullWidth size="small">
              <InputLabel>{t('sources.uaPlatform')}</InputLabel>
              <Select
                label={t('sources.uaPlatform')}
                value={state.flPlatform}
                onChange={(e) => update({ flPlatform: e.target.value })}
              >
                {FLCLASH_PLATFORMS.map((p) => (
                  <MenuItem key={p.value} value={p.value}>
                    {p.label}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </Grid>
        )}

        {state.preset === 'sing-box-official' && (
          <>
            <Grid size={{ xs: 12, sm: 4 }}>
              <FormControl fullWidth size="small">
                <InputLabel>{t('sources.uaAppCode')}</InputLabel>
                <Select
                  label={t('sources.uaAppCode')}
                  value={state.sbClient}
                  onChange={(e) => update({ sbClient: e.target.value })}
                >
                  {SINGBOX_CLIENTS.map((c) => (
                    <MenuItem key={c.code} value={c.code}>
                      {c.label}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </Grid>
            <Grid size={{ xs: 12, sm: 6 }}>
              <Autocomplete
                freeSolo
                size="small"
                options={UA_LANGUAGES}
                value={state.sbLanguage}
                onChange={(_, val) => update({ sbLanguage: val ?? '' })}
                onInputChange={(_, val, reason) => {
                  if (reason === 'input' || reason === 'clear') {
                    update({ sbLanguage: val });
                  }
                }}
                renderInput={(params) => (
                  <TextField
                    {...params}
                    label={t('sources.uaLanguage')}
                    slotProps={{
                      ...params.slotProps,
                      htmlInput: { ...params.inputProps, ...NO_PM_SLOT_PROPS.htmlInput },
                    }}
                  />
                )}
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 6 }}>
              <TextField
                label={t('sources.uaBuildDetail')}
                size="small"
                fullWidth
                slotProps={NO_PM_SLOT_PROPS}
                value={state.sbDetail}
                onChange={(e) => update({ sbDetail: e.target.value })}
              />
            </Grid>
          </>
        )}
      </Grid>
    </Box>
  );
}
