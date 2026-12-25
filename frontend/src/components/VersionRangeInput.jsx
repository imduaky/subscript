import React, { useState, useEffect, useMemo } from 'react';
import { Autocomplete, Box, Stack, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import {
  getTargetPlatform,
  getPlatformVersions,
  parseVersionRangeBounds,
  formatVersionRangeBounds,
} from '@subscript/core';
import { useApp } from '../context/AppContext.jsx';

/**
 * Searchable Min - Max version range selector producing canonical `1.11.0 - *` format.
 * - Fetches live GitHub release versions via backend `/api/platforms/:target/versions` (cached)
 *   and falls back seamlessly to curated `TARGET_PLATFORMS[target].knownVersions`.
 * - Typing a prefix like `1.14` filters options to all matching `1.14.x` versions.
 * - Includes `*` to represent an unbounded lower or upper version limit.
 */
export default function VersionRangeInput({ target = 'sing-box', value = '', onChange, disabled = false }) {
  const { t } = useTranslation();
  const { mode, request } = useApp();

  const platform = useMemo(() => getTargetPlatform(target), [target]);
  const [versions, setVersions] = useState(() => getPlatformVersions(target, 'all'));

  useEffect(() => {
    const fallback = getPlatformVersions(target, 'all');
    setVersions(fallback);
    if (mode !== 'backend' || !target) return;

    let cancelled = false;
    request(`/api/platforms/${encodeURIComponent(target)}/versions?channel=all`)
      .then((res) => {
        if (!cancelled && Array.isArray(res?.versions) && res.versions.length > 0) {
          setVersions(res.versions);
        }
      })
      .catch(() => {
        // fallback already loaded
      });
    return () => {
      cancelled = true;
    };
  }, [target, mode, request, platform]);

  const { min, max } = useMemo(() => parseVersionRangeBounds(value), [value]);

  const options = useMemo(() => ['*', ...versions], [versions]);

  const filterOptions = (opts, { inputValue }) => {
    const q = String(inputValue || '').trim().toLowerCase();
    if (!q || q === '*') return opts;
    return opts.filter((opt) => opt === '*' || opt.toLowerCase().includes(q));
  };

  const handleMinChange = (nextMin) => {
    onChange(formatVersionRangeBounds(nextMin, max));
  };

  const handleMaxChange = (nextMax) => {
    onChange(formatVersionRangeBounds(min, nextMax));
  };

  const renderBoundSelect = (boundLabel, boundValue, onBoundChange) => (
    <Autocomplete
      freeSolo
      size="small"
      disabled={disabled}
      options={options}
      filterOptions={filterOptions}
      value={boundValue}
      inputValue={boundValue}
      onChange={(_, newVal) => onBoundChange(newVal ?? '*')}
      onInputChange={(_, newInput, reason) => {
        if (reason === 'input' || reason === 'clear') {
          onBoundChange(newInput || '*');
        }
      }}
      getOptionLabel={(opt) => (opt === '*' ? '*' : String(opt))}
      renderOption={(props, opt) => (
        <li {...props} key={opt}>
          {opt === '*' ? t('overrides.versionAny') : opt}
        </li>
      )}
      sx={{ flex: 1 }}
      renderInput={(params) => (
        <TextField
          {...params}
          label={boundLabel}
          autoComplete="off"
          slotProps={{
            htmlInput: {
              ...params.inputProps,
              autoComplete: 'off',
              'data-1p-ignore': 'true',
            },
          }}
        />
      )}
    />
  );

  return (
    <Box>
      <Typography variant="caption" color="text.secondary" sx={{ mb: 0.75, display: 'block', fontWeight: 500 }}>
        {t('overrides.versionRange')} {value ? `(${value})` : ''}
      </Typography>
      <Stack direction="row" spacing={1} alignItems="center">
        {renderBoundSelect(t('common.minVersion'), min, handleMinChange)}
        <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 600 }}>
          -
        </Typography>
        {renderBoundSelect(t('common.maxVersion'), max, handleMaxChange)}
      </Stack>
    </Box>
  );
}
