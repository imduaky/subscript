import React from 'react';
import { Box, Button, Stack, TextField } from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import { useTranslation } from 'react-i18next';
import { NO_PM_SLOT_PROPS } from '../utils/uiHelpers.js';

/**
 * Reusable resource page toolbar with unified search input, optional left controls,
 * batch-delete action when rows are selected, and right-aligned action buttons.
 */
export default function TableToolbar({
  search,
  onSearchChange,
  searchWidth = { xs: 165, sm: 290 },
  leftExtra = null,
  selectedCount = 0,
  onBatchDelete = null,
  selectionExtra = null,
  children = null,
}) {
  const { t } = useTranslation();

  return (
    <Stack direction="row" spacing={1} alignItems="center" sx={{ width: '100%' }}>
      <TextField
        size="small"
        placeholder={t('common.search')}
        value={search}
        onChange={(e) => onSearchChange(e.target.value)}
        autoComplete="off"
        slotProps={NO_PM_SLOT_PROPS}
        sx={{ width: searchWidth }}
      />
      {leftExtra}
      <Box sx={{ flex: 1 }} />
      {selectedCount > 0 && (
        <>
          {selectionExtra}
          {onBatchDelete && (
            <Button
              size="small"
              color="error"
              variant="outlined"
              startIcon={<DeleteIcon fontSize="small" />}
              onClick={onBatchDelete}
            >
              {t('common.batchDelete')} ({selectedCount})
            </Button>
          )}
        </>
      )}
      {children}
    </Stack>
  );
}
