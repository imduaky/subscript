import React, { useState, useMemo, useEffect } from 'react';
import {
  Box,
  Button,
  Chip,
  Collapse,
  DialogActions,
  DialogContent,
  IconButton,
  InputAdornment,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import CheckIcon from '@mui/icons-material/Check';
import SearchIcon from '@mui/icons-material/Search';
import CloseIcon from '@mui/icons-material/Close';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import { useTranslation } from 'react-i18next';
import { matchesLabelSelector, matchesSearchQuery } from '@subscript/core';
import AppDialog from './AppDialog.jsx';
import DialogHeader from './DialogHeader.jsx';

/**
 * Reusable Bubble Picker Dialog for selecting nodes, scripts, pipelines, or users.
 * - Single unified MD3 pill search bar supporting both keywords and `key=value` labels
 * - Automatic type/category filter chips derived from item `sublabel` when multiple types exist
 * - Optional collapsible "Dynamic Label Rule" (`labelSelector`) clearly separated from search
 *   so users understand it is a saved auto-inclusion rule rather than a duplicate search box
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
  const theme = useTheme();
  const [filterText, setFilterText] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [ruleOpen, setRuleOpen] = useState(() => Boolean(String(labelSelector || '').trim()));

  useEffect(() => {
    if (open) {
      setRuleOpen(Boolean(String(labelSelector || '').trim()));
      setTypeFilter('all');
    }
  }, [open, labelSelector]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const availableTypes = useMemo(() => {
    const set = new Set();
    for (const item of items) {
      if (item.sublabel) set.add(String(item.sublabel));
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [items]);

  // Collect all unique key=value labels across items for quick one-click dynamic label rule insertion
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
    return items.filter((i) => {
      if (typeFilter !== 'all' && String(i.sublabel || '') !== typeFilter) return false;
      if (!q) return true;
      return matchesSearchQuery(i, q, {
        getText: (x) => [x.label, x.sublabel],
      });
    });
  }, [items, filterText, typeFilter]);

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
        <Stack spacing={1.75}>
          {/* Single unified search bar + actions + optional Dynamic Label Rule toggle */}
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
            <TextField
              size="small"
              placeholder={t('common.search')}
              autoComplete="off"
              slotProps={{
                htmlInput: { autoComplete: 'off', 'data-1p-ignore': 'true' },
                input: {
                  startAdornment: (
                    <InputAdornment position="start" sx={{ ml: 0.25, mr: 0.25 }}>
                      <SearchIcon sx={{ fontSize: 18, color: 'text.secondary', opacity: 0.8 }} />
                    </InputAdornment>
                  ),
                  endAdornment: filterText ? (
                    <InputAdornment position="end">
                      <IconButton
                        size="small"
                        edge="end"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => setFilterText('')}
                        sx={{ p: 0.35 }}
                      >
                        <CloseIcon sx={{ fontSize: 15 }} />
                      </IconButton>
                    </InputAdornment>
                  ) : null,
                },
              }}
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              sx={{
                flex: 1,
                minWidth: 200,
                '& .MuiOutlinedInput-root': {
                  borderRadius: '9999px',
                  bgcolor: theme.md3.surfaceContainer,
                  pl: 1.25,
                  '& .MuiOutlinedInput-notchedOutline': { borderColor: 'transparent' },
                  '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: 'divider' },
                  '&.Mui-focused .MuiOutlinedInput-notchedOutline': {
                    borderColor: 'primary.main',
                    borderWidth: 1.5,
                  },
                },
              }}
            />

            {enableLabelSelector && (
              <Chip
                clickable
                size="small"
                icon={<AutoAwesomeIcon sx={{ fontSize: 15 }} />}
                color={labelSelector.trim() || ruleOpen ? 'primary' : 'default'}
                variant={labelSelector.trim() ? 'filled' : 'outlined'}
                label={
                  labelSelector.trim()
                    ? `${t('common.dynamicLabelRule')} (${matchedBySelectorCount})`
                    : t('common.dynamicLabelRule')
                }
                onClick={() => setRuleOpen((v) => !v)}
                sx={{ height: 32, px: 0.5 }}
              />
            )}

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

          {/* Optional Collapsible Saved Dynamic Label Rule Card (clearly distinct from search) */}
          {enableLabelSelector && (
            <Collapse in={ruleOpen} unmountOnExit>
              <Box
                sx={{
                  p: 1.75,
                  borderRadius: '20px',
                  bgcolor: theme.md3.surfaceLow,
                }}
              >
                <Typography variant="caption" fontWeight={600} color="primary" sx={{ display: 'block', mb: 0.5 }}>
                  {t('common.dynamicLabelRule')}
                </Typography>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1.25 }}>
                  {labelHint || t('common.dynamicLabelRuleDesc')}
                </Typography>
                <TextField
                  size="small"
                  fullWidth
                  label={t('common.labelSelector')}
                  autoComplete="off"
                  slotProps={{ htmlInput: { autoComplete: 'off', 'data-1p-ignore': 'true' } }}
                  value={labelSelector}
                  onChange={(e) => onLabelSelectorChange && onLabelSelectorChange(e.target.value)}
                />
                {availableLabelChips.length > 0 && (
                  <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, mt: 1.25 }}>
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
                  <Typography variant="caption" color="primary" sx={{ mt: 1, display: 'block' }}>
                    {t('common.autoMatchCount', { count: matchedBySelectorCount })}
                  </Typography>
                )}
              </Box>
            </Collapse>
          )}

          {/* Type / Protocol filter pills when multiple types exist */}
          {availableTypes.length > 1 && (
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
              <Chip
                size="small"
                clickable
                color={typeFilter === 'all' ? 'primary' : 'default'}
                variant={typeFilter === 'all' ? 'filled' : 'outlined'}
                label={t('common.allTypes')}
                onClick={() => setTypeFilter('all')}
              />
              {availableTypes.map((typeName) => (
                <Chip
                  key={typeName}
                  size="small"
                  clickable
                  color={typeFilter === typeName ? 'primary' : 'default'}
                  variant={typeFilter === typeName ? 'filled' : 'outlined'}
                  label={typeName}
                  onClick={() => setTypeFilter(typeFilter === typeName ? 'all' : typeName)}
                />
              ))}
            </Box>
          )}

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
                    sx={{ borderRadius: '9999px', px: 0.75, height: 34 }}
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
