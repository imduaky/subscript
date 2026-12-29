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
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { filterByQuery, sortItemsByLabels } from '@subscript/core';
import { useApp } from '../context/AppContext.jsx';
import ResizableTable from '../components/ResizableTable.jsx';
import ScriptFormDialog from '../components/ScriptFormDialog.jsx';
import TableToolbar from '../components/TableToolbar.jsx';
import TypeFilterSelect from '../components/TypeFilterSelect.jsx';
import { ScopeChip, SourceTypeChip, createLabelsColumn } from '../components/ResourceChips.jsx';

function resolveRouteScriptType(param) {
  if (param === 'node-group' || param === 'node_group') return 'node_group';
  if (param === 'node') return 'node';
  if (param === 'subscribe') return 'subscribe';
  return 'request';
}

export default function ScriptsPage() {
  const { t } = useTranslation();
  const { scriptType: routeParam } = useParams();
  const activeType = resolveRouteScriptType(routeParam);
  const { request, notify, setToolbarContent } = useApp();

  const [scripts, setScripts] = useState([]);
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [selectedIds, setSelectedIds] = useState([]);
  const [showAnonymous, setShowAnonymous] = useState(false);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState(null);

  useEffect(() => {
    if (activeType === 'request') setShowAnonymous(false);
  }, [activeType]);

  const loadScripts = useCallback(async () => {
    try {
      const qs = new URLSearchParams({ scriptType: activeType });
      if (showAnonymous) qs.set('includeAnonymous', 'true');
      const res = await request(`/api/scripts?${qs.toString()}`);
      setScripts(res.scripts || []);
      setSelectedIds([]);
    } catch (err) {
      notify(err.message, 'error');
    }
  }, [request, notify, activeType, showAnonymous]);

  useEffect(() => {
    loadScripts();
  }, [loadScripts]);

  const filteredScripts = useMemo(() => {
    const bySource =
      sourceFilter === 'all'
        ? scripts
        : scripts.filter((s) => (s.sourceType || 'inline') === sourceFilter);
    return sortItemsByLabels(filterByQuery(bySource, search));
  }, [scripts, sourceFilter, search]);

  const openCreate = useCallback(() => {
    setEditing(null);
    setEditorOpen(true);
  }, []);

  const handleBatchDelete = useCallback(async () => {
    const deletable = scripts.filter((s) => selectedIds.includes(s.id) && s.canEdit && !s.isAnonymous);
    if (deletable.length === 0) return;
    if (!window.confirm(t('common.batchDeleteConfirm', { count: deletable.length }))) return;
    try {
      for (const s of deletable) {
        await request(`/api/scripts/${s.id}`, { method: 'DELETE' });
      }
      setSelectedIds([]);
      notify(t('common.deleted'), 'success');
      await loadScripts();
    } catch (err) {
      notify(err.message, 'error');
    }
  }, [scripts, selectedIds, request, notify, t, loadScripts]);

  useEffect(() => {
    setToolbarContent(
      <TableToolbar
        search={search}
        onSearchChange={setSearch}
        searchWidth={{ xs: 150, sm: 250 }}
        selectedCount={selectedIds.length}
        onBatchDelete={handleBatchDelete}
        leftExtra={
          <Stack direction="row" spacing={1} alignItems="center" sx={{ flexShrink: 0 }}>
            <TypeFilterSelect
              value={sourceFilter}
              onChange={setSourceFilter}
              options={[
                { value: 'inline', label: t('common.inlineSource') },
                { value: 'remote', label: t('common.remoteSource') },
              ]}
              allLabel={t('common.source')}
              minWidth={104}
            />
            {activeType !== 'request' && (
              <FormControlLabel
                control={
                  <Switch
                    size="small"
                    checked={showAnonymous}
                    onChange={(e) => setShowAnonymous(e.target.checked)}
                  />
                }
                label={
                  <Typography variant="caption" sx={{ whiteSpace: 'nowrap' }}>
                    {t('common.showAnonymous')}
                  </Typography>
                }
                sx={{ ml: 0.25 }}
              />
            )}
          </Stack>
        }
      >
        <Button size="small" variant="contained" startIcon={<AddIcon fontSize="small" />} onClick={openCreate}>
          {t('scripts.createScript')}
        </Button>
      </TableToolbar>,
    );
    return () => setToolbarContent(null);
  }, [setToolbarContent, t, search, sourceFilter, activeType, showAnonymous, selectedIds.length, handleBatchDelete, openCreate]);

  const handleDelete = useCallback(
    async (script) => {
      try {
        await request(`/api/scripts/${script.id}`, { method: 'DELETE' });
        setSelectedIds((prev) => prev.filter((id) => id !== script.id));
        notify(t('common.deleted'), 'success');
        await loadScripts();
      } catch (err) {
        notify(err.message, 'error');
      }
    },
    [request, notify, t, loadScripts],
  );

  const columns = useMemo(
    () => [
      {
        id: 'name',
        label: t('common.name'),
        weight: 2.3,
        minWidth: 160,
        sortable: true,
        render: (s) => (
          <Stack direction="row" spacing={1} alignItems="center">
            <Typography variant="body2" fontWeight={500} noWrap>
              {s.name}
            </Typography>
            {s.isAnonymous ? (
              <Chip size="small" variant="outlined" label={t('common.anonymousTag')} sx={{ height: 19, fontSize: 10.5 }} />
            ) : (
              <ScopeChip isPrivate={s.isPrivate} compact />
            )}
          </Stack>
        ),
      },
      {
        id: 'sourceType',
        label: t('common.source'),
        weight: 1.1,
        minWidth: 100,
        sortable: true,
        render: (s) => <SourceTypeChip sourceType={s.sourceType} />,
      },
      createLabelsColumn(t, setSearch),
      {
        id: 'description',
        label: t('common.description'),
        weight: 2.5,
        minWidth: 160,
        render: (s) => (
          <Typography variant="caption" color="text.secondary" noWrap>
            {s.sourceType === 'remote' ? s.remoteUrl : s.description || '-'}
          </Typography>
        ),
      },
      {
        id: 'actions',
        label: '',
        weight: 0.4,
        minWidth: 50,
        defaultWidth: 56,
        render: (s) =>
          s.canEdit && !s.isAnonymous ? (
            <IconButton
              size="small"
              color="error"
              onClick={(e) => {
                e.stopPropagation();
                handleDelete(s);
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
        rows={filteredScripts}
        emptyText={t('common.empty')}
        selectable
        selectedIds={selectedIds}
        onSelectionChange={setSelectedIds}
        onRowClick={(s) => {
          setEditing(s);
          setEditorOpen(true);
        }}
      />

      <ScriptFormDialog
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        editing={editing}
        defaultScriptType={activeType}
        lockScriptType
        allScripts={scripts}
        onSaved={loadScripts}
      />
    </Box>
  );
}
