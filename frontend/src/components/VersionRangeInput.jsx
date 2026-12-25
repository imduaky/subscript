import React, { useState, useEffect, useMemo } from 'react';
import { Autocomplete, Box, Stack, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import {
  getPlatformVersions,
  parseVersionRangeBounds,
  formatVersionRangeBounds,
} from '@subscript/core';
import { useApp } from '../context/AppContext.jsx';
import { NO_PM_SLOT_PROPS } from '../utils/uiHelpers.js';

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
  }, [target, mode, request]);

  const { min, max } = useMemo(() => parseVersionRangeBounds(value), [value]);
  const [minInput, setMinInput] = useState(min);
  const [maxInput, setMaxInput] = useState(max);

  useEffect(() => {
    setMinInput(min);
  }, [min]);

  useEffect(() => {
    setMaxInput(max);
  }, [max]);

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

  const renderBoundSelect = (boundLabel, boundValue, boundInput, setBoundInput, onBoundChange) => (
    <Autocomplete
      freeSolo
      size="small"
      disabled={disabled}
      options={options}
      filterOptions={filterOptions}
      value={boundValue}
      inputValue={boundInput}
      onChange={(_, newVal) => {
        const resolved = newVal ?? '*';
        setBoundInput(resolved);
        onBoundChange(resolved);
      }}
      onInputChange={(_, newInput, reason) => {
        if (reason === 'input' || reason === 'clear') {
          setBoundInput(newInput);
          if (newInput.trim()) {
            onBoundChange(newInput.trim());
          }
        }
      }}
      onBlur={() => {
        const trimmed = String(boundInput || '').trim();
        const resolved = trimmed || '*';
        setBoundInput(resolved);
        onBoundChange(resolved);
      }}
      getOptionLabel={(opt) => (opt === '*' ? '*' : String(opt))}
      renderOption={(props, opt) => {
        const { key: _key, ...liProps } = props;
        return (
          <li {...liProps} key={opt}>
            {opt === '*' ? t('overrides.versionAny') : opt}
          </li>
        );
      }}
      sx={{ flex: 1 }}
      renderInput={(params) => (
        <TextField
          {...params}
          label={boundLabel}
          slotProps={{
            ...params.slotProps,
            htmlInput: {
              ...params.inputProps,
              ...NO_PM_SLOT_PROPS.htmlInput,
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
        {renderBoundSelect(t('common.minVersion'), min, minInput, setMinInput, handleMinChange)}
        <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 600 }}>
          -
        </Typography>
        {renderBoundSelect(t('common.maxVersion'), max, maxInput, setMaxInput, handleMaxChange)}
      </Stack>
    </Box>
  );
}
