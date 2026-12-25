import React from 'react';
import { Chip, Stack, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { getSortedLabelEntries, getLabelSortKey } from '@subscript/core';

export function ScopeChip({ isPrivate, compact = false }) {
  const { t } = useTranslation();
  return (
    <Chip
      size="small"
      variant="outlined"
      color={isPrivate ? 'warning' : 'primary'}
      label={isPrivate ? t('common.privateTag') : t('common.globalTag')}
      sx={compact ? { height: 19, fontSize: 10.5 } : { height: 20, fontSize: 11 }}
    />
  );
}

export function SourceTypeChip({ sourceType }) {
  const { t } = useTranslation();
  const isRemote = sourceType === 'remote';
  return (
    <Chip
      size="small"
      variant="outlined"
      color={isRemote ? 'info' : 'default'}
      label={isRemote ? t('common.remoteSource') : t('common.inlineSource')}
      sx={{ height: 20, fontSize: 11 }}
    />
  );
}

/**
 * Build the canonical sortable Labels column shared across all resource tables.
 */
export function createLabelsColumn(t, onFilterByLabel, { weight = 2, minWidth = 130 } = {}) {
  return {
    id: 'labels',
    label: t('common.labels'),
    weight,
    minWidth,
    sortable: true,
    sortValue: (row) => getLabelSortKey(row.labels),
    render: (row) => {
      const entries = getSortedLabelEntries(row.labels);
      if (entries.length === 0) {
        return (
          <Typography variant="caption" color="text.disabled">
            -
          </Typography>
        );
      }
      return (
        <Stack direction="row" spacing={0.5} sx={{ overflow: 'hidden' }}>
          {entries.map(([k, v]) => (
            <Chip
              key={k}
              size="small"
              variant="outlined"
              label={v ? `${k}=${v}` : k}
              onClick={(e) => {
                e.stopPropagation();
                onFilterByLabel(v ? `${k}=${v}` : `${k}=*`);
              }}
              sx={{ height: 20, fontSize: 11 }}
            />
          ))}
        </Stack>
      );
    },
  };
}
