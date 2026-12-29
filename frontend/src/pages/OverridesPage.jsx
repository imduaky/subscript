import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Box,
  Button,
  Chip,
  FormControlLabel,
  IconButton,
  Stack,
  Switch,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import { useTranslation } from 'react-i18next';
import { TARGET_PLATFORMS, filterByQuery, sortItemsByLabels } from '@subscript/core';
import { useApp } from '../context/AppContext.jsx';
import { localDb } from '../services/localDb.js';
import ResizableTable from '../components/ResizableTable.jsx';
import OverrideFormDialog from '../components/OverrideFormDialog.jsx';
import TableToolbar from '../components/TableToolbar.jsx';
import TypeFilterSelect from '../components/TypeFilterSelect.jsx';
import { SourceTypeChip, createLabelsColumn } from '../components/ResourceChips.jsx';

export default function OverridesPage() {
  const { t } = useTranslation();
  const { mode, request, notify, setToolbarContent } = useApp();
  const isBackend = mode === 'backend';

  const [overrides, setOverrides] = useState([]);
  const [search, setSearch] = useState('');
  const [targetFilter, setTargetFilter] = useState('all');
  const [formatFilter, setFormatFilter] = useState('all');
  const [selectedIds, setSelectedIds] = useState([]);
  const [showAnonymous, setShowAnonymous] = useState(false);

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);

  const loadData = useCallback(async () => {
    try {
      if (isBackend) {
        const res = await request(`/api/overrides${showAnonymous ? '?includeAnonymous=true' : ''}`);
        setOverrides(res.overrides || []);
      } else {
        const list = await localDb.list('overrides');
        if (showAnonymous) {
          const nodes = await localDb.list('nodes');
          for (const n of nodes) {
            for (const [tKey, rawSpec] of Object.entries(n.anonymousOverrides || {})) {
              const specs = Array.isArray(rawSpec) ? rawSpec : [rawSpec];
              specs.forEach((spec, idx) => {
                if (!spec) return;
                const suffix = specs.length > 1 ? `#${idx + 1}` : '';
                list.push({
                  id: `anon:node:${n.id}:${tKey}:${idx}`,
                  name: `anon:${n.name}:${tKey}${suffix}`,
                  target: tKey,
                  format: spec.format || 'json',
                  sourceType: spec.sourceType || 'inline',
                  labels: n.labels || {},
                  content: spec.content,
                  isAnonymous: true,
                  canEdit: false,
                });
              });
            }
          }
        }
        setOverrides(list);
      }
    } catch (err) {
      notify(err.message, 'error');
    }
  }, [isBackend, showAnonymous, request, notify]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filteredOverrides = useMemo(() => {
    const byFilters = overrides.filter((o) => {
      if (targetFilter !== 'all' && o.target !== targetFilter) return false;
      if (formatFilter !== 'all' && o.format !== formatFilter) return false;
      return true;
    });
    return sortItemsByLabels(filterByQuery(byFilters, search));
  }, [overrides, targetFilter, formatFilter, search]);

  const openCreate = useCallback(() => {
    setEditing(null);
    setOpen(true);
  }, []);

  const handleBatchDelete = useCallback(async () => {
    const deletable = overrides.filter((o) => selectedIds.includes(o.id) && o.canEdit !== false && !o.isAnonymous);
    if (deletable.length === 0) return;
    if (!window.confirm(t('common.batchDeleteConfirm', { count: deletable.length }))) return;
    try {
      for (const ov of deletable) {
        if (isBackend) await request(`/api/overrides/${ov.id}`, { method: 'DELETE' });
        else await localDb.remove('overrides', ov.id);
      }
      setSelectedIds([]);
      notify(t('common.deleted'), 'success');
      await loadData();
    } catch (err) {
      notify(err.message, 'error');
    }
  }, [overrides, selectedIds, isBackend, request, notify, t, loadData]);

  useEffect(() => {
    setToolbarContent(
      <TableToolbar
        search={search}
        onSearchChange={setSearch}
        searchWidth={{ xs: 155, sm: 260 }}
        selectedCount={selectedIds.length}
        onBatchDelete={handleBatchDelete}
        leftExtra={
          <Stack direction="row" spacing={1} alignItems="center" sx={{ flexShrink: 0 }}>
            <TypeFilterSelect
              value={targetFilter}
              onChange={setTargetFilter}
              options={TARGET_PLATFORMS.map((p) => ({ value: p.id, label: p.label }))}
              allLabel={t('overrides.target')}
              minWidth={108}
            />
            <TypeFilterSelect
              value={formatFilter}
              onChange={setFormatFilter}
              options={[
                { value: 'js', label: 'JS' },
                { value: 'json', label: 'JSON' },
                { value: 'yaml', label: 'YAML' },
              ]}
              allLabel={t('overrides.format')}
              minWidth={90}
            />
            <FormControlLabel
              control={
                <Switch
                  size="small"
                  checked={showAnonymous}
                  onChange={(e) => setShowAnonymous(e.target.checked)}
                />
              }
              label={<Typography variant="caption" sx={{ whiteSpace: 'nowrap' }}>{t('common.showAnonymous')}</Typography>}
              sx={{ ml: 0.25 }}
            />
          </Stack>
        }
      >
        <Button size="small" variant="contained" startIcon={<AddIcon fontSize="small" />} onClick={openCreate}>
          {t('overrides.createOverride')}
        </Button>
      </TableToolbar>,
    );
    return () => setToolbarContent(null);
  }, [setToolbarContent, t, search, targetFilter, formatFilter, showAnonymous, selectedIds.length, handleBatchDelete, openCreate]);

  const handleDelete = useCallback(
    async (ov) => {
      try {
        if (isBackend) await request(`/api/overrides/${ov.id}`, { method: 'DELETE' });
        else await localDb.remove('overrides', ov.id);
        setSelectedIds((prev) => prev.filter((id) => id !== ov.id));
        notify(t('common.deleted'), 'success');
        await loadData();
      } catch (err) {
        notify(err.message, 'error');
      }
    },
    [isBackend, request, notify, t, loadData],
  );

  const columns = useMemo(
    () => [
      {
        id: 'name',
        label: t('common.name'),
        weight: 2.3,
        minWidth: 160,
        sortable: true,
        render: (ov) => (
          <Stack direction="row" spacing={1} alignItems="center">
            <Typography variant="body2" fontWeight={500} noWrap>
              {ov.name}
            </Typography>
            {ov.isAnonymous && (
              <Chip size="small" variant="outlined" label={t('common.anonymousTag')} sx={{ height: 19, fontSize: 10.5 }} />
            )}
          </Stack>
        ),
      },
      {
        id: 'target',
        label: t('overrides.target'),
        weight: 1.1,
        minWidth: 105,
        sortable: true,
        render: (ov) => <Chip size="small" variant="outlined" label={ov.target} sx={{ height: 20, fontSize: 11 }} />,
      },
      {
        id: 'format',
        label: t('overrides.format'),
        weight: 0.9,
        minWidth: 85,
        sortable: true,
        render: (ov) => (
          <Chip
            size="small"
            color={ov.format === 'js' ? 'primary' : 'default'}
            label={(ov.format || 'json').toUpperCase()}
            sx={{ height: 20, fontSize: 11 }}
          />
        ),
      },
      {
        id: 'sourceType',
        label: t('common.source'),
        weight: 1,
        minWidth: 95,
        sortable: true,
        render: (ov) => <SourceTypeChip sourceType={ov.sourceType} />,
      },
      {
        id: 'versionRange',
        label: t('overrides.version'),
        weight: 1.4,
        minWidth: 110,
        render: (ov) => (
          <Typography variant="caption" color="text.secondary">
            {ov.versionRange || '*'}
          </Typography>
        ),
      },
      createLabelsColumn(t, setSearch),
      {
        id: 'actions',
        label: '',
        weight: 0.4,
        minWidth: 50,
        defaultWidth: 56,
        render: (ov) =>
          !ov.isAnonymous ? (
            <IconButton
              size="small"
              color="error"
              disabled={ov.canEdit === false}
              onClick={(e) => {
                e.stopPropagation();
                handleDelete(ov);
              }}
            >
              <DeleteIcon fontSize="small" />
            </IconButton>
          ) : null,
      },
    ],
    [t, handleDelete],
  );

  return (
    <Box sx={{ height: '100%' }}>
      <ResizableTable
        columns={columns}
        rows={filteredOverrides}
        emptyText={t('common.empty')}
        selectable
        selectedIds={selectedIds}
        onSelectionChange={setSelectedIds}
        onRowClick={(ov) => {
          setEditing(ov);
          setOpen(true);
        }}
      />

      <OverrideFormDialog
        open={open}
        onClose={() => setOpen(false)}
        editing={editing}
        allOverrides={overrides}
        onSaved={loadData}
      />
    </Box>
  );
}
