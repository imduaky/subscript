import React from 'react';
import { FormControlLabel, Stack, Switch, TextField } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { NO_PM_SLOT_PROPS } from '../utils/uiHelpers.js';

/**
 * Shared remote HTTPS script/override URL and cache configuration fields.
 */
export default function RemoteCacheFields({
  remoteUrl,
  onRemoteUrlChange,
  cacheEnabled,
  onCacheEnabledChange,
  cacheTtl,
  onCacheTtlChange,
  cacheKey,
  onCacheKeyChange,
  disabled = false,
}) {
  const { t } = useTranslation();

  return (
    <Stack spacing={1.5}>
      <TextField
        label={t('common.remoteUrl')}
        size="small"
        fullWidth
        required
        autoComplete="off"
        slotProps={NO_PM_SLOT_PROPS}
        disabled={disabled}
        value={remoteUrl}
        onChange={(e) => onRemoteUrlChange(e.target.value)}
      />
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems="center">
        <FormControlLabel
          control={
            <Switch
              size="small"
              disabled={disabled}
              checked={cacheEnabled}
              onChange={(e) => onCacheEnabledChange(e.target.checked)}
            />
          }
          label={t('common.enableCache')}
        />
        {cacheEnabled && (
          <>
            <TextField
              label={t('common.cacheTtl')}
              type="number"
              size="small"
              disabled={disabled}
              value={cacheTtl}
              onChange={(e) => onCacheTtlChange(Number(e.target.value))}
              sx={{ width: 160 }}
            />
            <TextField
              label={t('common.cacheKey')}
              size="small"
              fullWidth
              disabled={disabled}
              autoComplete="off"
              slotProps={NO_PM_SLOT_PROPS}
              value={cacheKey}
              onChange={(e) => onCacheKeyChange(e.target.value)}
            />
          </>
        )}
      </Stack>
    </Stack>
  );
}
