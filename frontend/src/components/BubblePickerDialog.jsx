import React, { useState, useMemo } from 'react';
import {
  Box,
  Button,
  Chip,
  DialogActions,
  DialogContent,
  Divider,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import { useTranslation } from 'react-i18next';
import { matchesLabelSelector, matchesSearchQuery } from '@subscript/core';
import AppDialog from './AppDialog.jsx';
import DialogHeader from './DialogHeader.jsx';
import PlainHint from './PlainHint.jsx';

/**
 * Reusable Bubble Picker Dialog for selecting nodes, scripts, pipelines, or users.
 * - Lists items in their exact canonical order as clickable rounded bubbles
 * - Supports unified text + label search filtering
 * - Optionally supports a Kubernetes-style `labelSelector` so newly labeled nodes are included automatically
 */
export default function BubblePickerDialog({
  open,
  onClose,
  title,
  items = [], // [{ id, label, sublabel?, labels? }]
  selectedIds = [],
  onChange,
  enableLabelSelector = false,
  labelSelector = '',
  onLabelSelectorChange,
  labelHint = '',
}) {
  const { t } = useTranslation();
  const [filterText, setFilterText] = useState('');

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  // Collect all unique key=value labels across items for quick one-click label selector insertion
  const availableLabelChips = useMemo(() => {
    const pairs = new Set();
    for (const item of items) {
      for (const [k, v] of Object.entries(item.labels || {})) {
        pairs.add(`${k}=${v}`);
      }
    }
    return Array.from(pairs).sort();
  }, [items]);

  const visibleItems = useMemo(() => {
    const q = filterText.trim();
    if (!q) return items;
    return items.filter((i) =>
      matchesSearchQuery(i, q, {
        getText: (x) => [x.label, x.sublabel],
      }),
    );
  }, [items, filterText]);

  const toggleItem = (id) => {
    if (!onChange) return;
    if (selectedSet.has(id)) {
      onChange(selectedIds.filter((x) => x !== id));
    } else {
      onChange([...selectedIds, id]);
    }
  };

  const appendLabelRule = (pair) => {
    if (!onLabelSelectorChange) return;
    const current = String(labelSelector || '')
      .split(/\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (current.includes(pair)) {
      onLabelSelectorChange(current.filter((x) => x !== pair).join(' '));
    } else {
      onLabelSelectorChange([...current, pair].join(' '));
    }
  };

  const matchedBySelectorCount = useMemo(() => {
    if (!enableLabelSelector || !labelSelector.trim()) return 0;
    return items.filter((i) => matchesLabelSelector(i.labels, labelSelector)).length;
  }, [enableLabelSelector, labelSelector, items]);

  return (
    <AppDialog open={open} onClose={onClose} maxWidth="md" fullWidth>
      <DialogHeader title={title} onClose={onClose} />
      <DialogContent dividers>
        <Stack spacing={2}>
          {enableLabelSelector && (
            <Box>
              <TextField
                size="small"
                fullWidth
                label={t('common.labelSelector')}
                autoComplete="off"
                slotProps={{ htmlInput: { autoComplete: 'off', 'data-1p-ignore': 'true' } }}
                value={labelSelector}
                onChange={(e) => onLabelSelectorChange && onLabelSelectorChange(e.target.value)}
              />
              {labelHint && <PlainHint sx={{ mt: 0.5 }}>{labelHint}</PlainHint>}
              {availableLabelChips.length > 0 && (
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, mt: 1 }}>
                  {availableLabelChips.map((pair) => {
                    const active = String(labelSelector || '')
                      .split(/[\s,]+/)
                      .map((s) => s.trim())
                      .includes(pair);
                    return (
                      <Chip
                        key={pair}
                        size="small"
                        label={pair}
                        color={active ? 'primary' : 'default'}
                        variant={active ? 'filled' : 'outlined'}
                        onClick={() => appendLabelRule(pair)}
                      />
                    );
                  })}
                </Box>
              )}
              {labelSelector.trim() && (
                <Typography variant="caption" color="primary" sx={{ mt: 0.75, display: 'block' }}>
                  {t('common.autoMatchCount', { count: matchedBySelectorCount })}
                </Typography>
              )}
              <Divider sx={{ mt: 2 }} />
            </Box>
          )}

          <Stack direction="row" spacing={1} alignItems="center">
            <TextField
              size="small"
              fullWidth
              placeholder={t('common.search')}
              autoComplete="off"
              slotProps={{ htmlInput: { autoComplete: 'off', 'data-1p-ignore': 'true' } }}
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
            />
            <Button
              size="small"
              onClick={() => onChange && onChange(visibleItems.map((i) => i.id))}
              sx={{ whiteSpace: 'nowrap' }}
            >
              {t('common.selectAll')}
            </Button>
            <Button size="small" onClick={() => onChange && onChange([])} sx={{ whiteSpace: 'nowrap' }}>
              {t('common.clear')}
            </Button>
          </Stack>

          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, py: 0.5 }}>
            {visibleItems.length === 0 ? (
              <Typography variant="body2" color="text.secondary">
                {t('common.noMatchingItems')}
              </Typography>
            ) : (
              visibleItems.map((item) => {
                const isSelected = selectedSet.has(item.id);
                const isDynamicMatch =
                  enableLabelSelector &&
                  labelSelector.trim() &&
                  matchesLabelSelector(item.labels, labelSelector);

                return (
                  <Chip
                    key={item.id}
                    clickable
                    icon={isSelected ? <CheckIcon fontSize="small" /> : undefined}
                    color={isSelected ? 'primary' : isDynamicMatch ? 'info' : 'default'}
                    variant={isSelected ? 'filled' : 'outlined'}
                    label={item.sublabel ? `${item.label} · ${item.sublabel}` : item.label}
                    onClick={() => toggleItem(item.id)}
                    sx={{ borderRadius: 4, px: 0.5 }}
                  />
                );
              })
            )}
          </Box>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button variant="contained" onClick={onClose}>
          {t('common.confirm')} ({selectedIds.length})
        </Button>
      </DialogActions>
    </AppDialog>
  );
}
