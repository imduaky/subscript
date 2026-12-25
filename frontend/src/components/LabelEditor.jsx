import React, { useState, useMemo } from 'react';
import { Autocomplete, Box, Button, Chip, Stack, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import {
  validateLabelKey,
  validateLabelValue,
  normalizeLabels,
  getSortedLabelEntries,
} from '@subscript/core';
import FieldHint from './FieldHint.jsx';

/**
 * Reusable Kubernetes-style key=value label editor.
 * - Enforces strict Kubernetes label key & value validation (no spaces, [A-Za-z0-9._-], optional DNS prefix)
 * - Always keeps keys sorted in lexicographical order
 * - Clicking an existing label chip fills inputs for quick edit-and-overwrite
 */
export default function LabelEditor({ labels = {}, onChange, allItems = [], disabled = false }) {
  const { t } = useTranslation();
  const [keyInput, setKeyInput] = useState('');
  const [valInput, setValInput] = useState('');
  const [validationError, setValidationError] = useState('');

  const { knownKeys, valuesByKey } = useMemo(() => {
    const keys = new Set();
    const map = new Map();
    for (const item of allItems || []) {
      for (const [k, v] of Object.entries(item?.labels || {})) {
        keys.add(k);
        if (!map.has(k)) map.set(k, new Set());
        if (v) map.get(k).add(String(v));
      }
    }
    return { knownKeys: Array.from(keys).sort(), valuesByKey: map };
  }, [allItems]);

  const valueOptions = useMemo(() => {
    const set = valuesByKey.get(keyInput);
    if (set) return Array.from(set).sort();
    const all = new Set();
    for (const s of valuesByKey.values()) {
      for (const v of s) all.add(v);
    }
    return Array.from(all).sort();
  }, [valuesByKey, keyInput]);

  const savePair = () => {
    if (disabled) return;
    const kr = validateLabelKey(keyInput);
    if (!kr.valid) {
      setValidationError(t('common.invalidLabelRule'));
      return;
    }
    const vr = validateLabelValue(valInput);
    if (!vr.valid) {
      setValidationError(t('common.invalidLabelRule'));
      return;
    }
    setValidationError('');
    onChange(normalizeLabels({ ...(labels || {}), [keyInput]: valInput }));
    setKeyInput('');
    setValInput('');
  };

  const removeKey = (k) => {
    if (disabled) return;
    const next = { ...(labels || {}) };
    delete next[k];
    onChange(normalizeLabels(next));
  };

  const entries = getSortedLabelEntries(labels);

  return (
    <Box>
      <Box sx={{ mb: 1 }}>
        <FieldHint label={t('common.labels')} description={t('terms.labels')} />
      </Box>
      {!disabled && (
        <>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ mb: validationError ? 0.5 : 1 }} alignItems="center">
            <Autocomplete
              freeSolo
              size="small"
              options={knownKeys}
              inputValue={keyInput}
              onInputChange={(_, v) => {
                setKeyInput(v);
                if (validationError) setValidationError('');
              }}
              sx={{ flex: 1, width: '100%' }}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label={t('common.labelKey')}
                  error={Boolean(validationError && !validateLabelKey(keyInput).valid)}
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
            <Autocomplete
              freeSolo
              size="small"
              options={valueOptions}
              inputValue={valInput}
              onInputChange={(_, v) => {
                setValInput(v);
                if (validationError) setValidationError('');
              }}
              sx={{ flex: 1, width: '100%' }}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label={t('common.labelValue')}
                  error={Boolean(validationError && !validateLabelValue(valInput).valid)}
                  autoComplete="off"
                  slotProps={{
                    htmlInput: {
                      ...params.inputProps,
                      autoComplete: 'off',
                      'data-1p-ignore': 'true',
                    },
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      savePair();
                    }
                  }}
                />
              )}
            />
            <Button size="small" variant="outlined" onClick={savePair} sx={{ whiteSpace: 'nowrap' }}>
              {t('common.add')}
            </Button>
          </Stack>
          {validationError && (
            <Typography variant="caption" color="error" sx={{ display: 'block', mb: 1 }}>
              {validationError}
            </Typography>
          )}
        </>
      )}
      {entries.length > 0 && (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
          {entries.map(([k, v]) => (
            <Chip
              key={k}
              size="small"
              clickable={!disabled}
              variant="outlined"
              label={v ? `${k}=${v}` : k}
              onClick={
                disabled
                  ? undefined
                  : () => {
                      setKeyInput(k);
                      setValInput(String(v));
                      setValidationError('');
                    }
              }
              onDelete={disabled ? undefined : () => removeKey(k)}
            />
          ))}
        </Box>
      )}
    </Box>
  );
}
