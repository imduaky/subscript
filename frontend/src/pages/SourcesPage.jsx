import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Box,
  Button,
  Chip,
  CircularProgress,
  IconButton,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import SyncIcon from '@mui/icons-material/Sync';
import VisibilityIcon from '@mui/icons-material/Visibility';
import { useTranslation } from 'react-i18next';
import { filterByQuery, sortItemsByLabels } from '@subscript/core';
import { useApp } from '../context/AppContext.jsx';
import ResizableTable from '../components/ResizableTable.jsx';
import TableToolbar from '../components/TableToolbar.jsx';
import SourceFormDialog from '../components/SourceFormDialog.jsx';
import ConversionPreviewDialog from '../components/ConversionPreviewDialog.jsx';
import { ScopeChip, createLabelsColumn } from '../components/ResourceChips.jsx';

export default function SourcesPage() {
  const { t } = useTranslation();
  const { request, notify, setToolbarContent } = useApp();

  const [sources, setSources] = useState([]);
  const [subscribeScripts, setSubscribeScripts] = useState([]);
  const [subscribePipelines, setSubscribePipelines] = useState([]);
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState([]);
  const [fetchingIds, setFetchingIds] = useState({});

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [previewState, setPreviewState] = useState({ open: false, title: '', nodes: [] });

  const loadAll = useCallback(async () => {
    try {
      const [sRes, scRes, pRes] = await Promise.all([
        request('/api/sources'),
        request('/api/scripts?scriptType=subscribe'),
        request('/api/pipelines?kind=subscribe'),
      ]);
      setSources(sRes.sources || []);
      setSubscribeScripts(scRes.scripts || []);
      setSubscribePipelines(pRes.pipelines || []);
    } catch (err) {
      notify(err.message, 'error');
    }
  }, [request, notify]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const filteredSources = useMemo(
    () =>
      sortItemsByLabels(
        filterByQuery(sources, search, {
          getText: (s) => [s.name, s.mode, s.format, s.lastFetchStatus],
        }),
      ),
    [sources, search],
  );

  const openCreate = useCallback(() => {
    setEditing(null);
    setDialogOpen(true);
  }, []);

  const handleBatchDelete = useCallback(async () => {
    const deletable = sources.filter((s) => selectedIds.includes(s.id) && s.canEdit);
    if (deletable.length === 0) return;
    if (!window.confirm(t('common.batchDeleteConfirm', { count: deletable.length }))) return;
    try {
      for (const s of deletable) {
        await request(`/api/sources/${s.id}`, { method: 'DELETE' });
      }
      setSelectedIds([]);
      notify(t('common.deleted'), 'success');
      await loadAll();
    } catch (err) {
      notify(err.message, 'error');
    }
  }, [sources, selectedIds, request, notify, t, loadAll]);

  useEffect(() => {
    setToolbarContent(
      <TableToolbar
        search={search}
        onSearchChange={setSearch}
        selectedCount={selectedIds.length}
        onBatchDelete={handleBatchDelete}
      >
        <Button size="small" variant="contained" startIcon={<AddIcon fontSize="small" />} onClick={openCreate}>
          {t('sources.createSource')}
        </Button>
      </TableToolbar>,
    );
    return () => setToolbarContent(null);
  }, [setToolbarContent, t, search, selectedIds.length, handleBatchDelete, openCreate]);

  const handleOpenEdit = useCallback(
    async (src) => {
      if (!src.canEdit) return;
      try {
        const res = await request(`/api/sources/${src.id}`);
        setEditing(res.source);
        setDialogOpen(true);
      } catch (err) {
        notify(err.message, 'error');
      }
    },
    [request, notify],
  );

  const handleFetchNow = useCallback(
    async (src) => {
      setFetchingIds((p) => ({ ...p, [src.id]: true }));
      try {
        const res = await request(`/api/sources/${src.id}/fetch`, { method: 'POST', body: {} });
        notify(
          res.needsManualFormat ? t('sources.formatUndetected') : t('sources.fetchSuccess'),
          res.needsManualFormat ? 'warning' : 'success',
        );
        await loadAll();
      } catch (err) {
        notify(err.message, 'error');
        await loadAll();
      } finally {
        setFetchingIds((p) => ({ ...p, [src.id]: false }));
      }
    },
    [request, notify, t, loadAll],
  );

  const handlePreviewSource = useCallback(
    async (src) => {
      try {
        const res = await request('/api/sources/preview', {
          method: 'POST',
          body: { sourceId: src.id, bypassCache: false },
        });
        setPreviewState({
          open: true,
          title: `${t('common.preview')}: ${src.name} (${t('sources.nodeCount', { count: (res.nodes || []).length })})`,
          nodes: res.nodes || [],
        });
      } catch (err) {
        notify(err.message, 'error');
      }
    },
    [request, notify, t],
  );

  const handleDelete = useCallback(
    async (src) => {
      try {
        await request(`/api/sources/${src.id}`, { method: 'DELETE' });
        setSelectedIds((prev) => prev.filter((id) => id !== src.id));
        notify(t('common.deleted'), 'success');
        await loadAll();
      } catch (err) {
        notify(err.message, 'error');
      }
    },
    [request, notify, t, loadAll],
  );

  const modeLabel = useCallback(
    (mode) => {
      if (mode === 'auto') return t('sources.modeAuto');
      if (mode === 'manual_fetch') return t('sources.modeManualFetch');
      return t('sources.modeManualInput');
    },
    [t],
  );

  const formatLabel = useCallback(
    (fmt) => {
      if (fmt === 'mihomo') return 'Mihomo';
      if (fmt === 'sing-box') return 'Sing-box';
      if (fmt === 'uri') return 'URI';
      if (fmt === 'internal') return t('nodes.previewInternal');
      return t('sources.formatUnset');
    },
    [t],
  );

  const columns = useMemo(
    () => [
      {
        id: 'name',
        label: t('common.name'),
        weight: 2.1,
        minWidth: 160,
        sortable: true,
        render: (s) => (
          <Stack direction="row" spacing={1} alignItems="center">
            <Typography variant="body2" fontWeight={500} noWrap>
              {s.name}
            </Typography>
            <ScopeChip isPrivate={s.isPrivate} compact />
          </Stack>
        ),
      },
      {
        id: 'mode',
        label: t('sources.mode'),
        weight: 1.2,
        minWidth: 105,
        sortable: true,
        render: (s) => (
          <Stack direction="row" spacing={0.5} alignItems="center">
            <Chip
              size="small"
              color={s.mode === 'auto' ? 'primary' : 'default'}
              variant="outlined"
              label={modeLabel(s.mode)}
              sx={{ height: 20, fontSize: 11 }}
            />
            {s.hasProxy && (
              <Chip size="small" color="info" variant="outlined" label={t('sources.proxyTag')} sx={{ height: 20, fontSize: 10.5 }} />
            )}
          </Stack>
        ),
      },
      {
        id: 'format',
        label: t('sources.format'),
        weight: 1,
        minWidth: 95,
        sortable: true,
        render: (s) => (
          <Chip
            size="small"
            color={s.format ? 'default' : 'warning'}
            variant="outlined"
            label={formatLabel(s.format)}
            sx={{ height: 20, fontSize: 11 }}
          />
        ),
      },
      createLabelsColumn(t, setSearch, { weight: 1.7, minWidth: 120 }),
      {
        id: 'status',
        label: t('common.status'),
        weight: 1.8,
        minWidth: 145,
        render: (s) => (
          <Stack spacing={0.25}>
            <Stack direction="row" spacing={0.5} alignItems="center">
              <Chip
                size="small"
                color={
                  s.lastFetchStatus === 'error'
                    ? 'error'
                    : s.hasContent
                      ? 'success'
                      : 'default'
                }
                variant="outlined"
                label={
                  s.lastFetchStatus === 'error'
                    ? t('sources.statusError')
                    : s.hasContent
                      ? t('sources.statusReady')
                      : t('sources.statusEmpty')
                }
                sx={{ height: 19, fontSize: 10.5 }}
              />
              {s.contentUpdatedAt && (
                <Typography variant="caption" color="text.secondary" noWrap>
                  {new Date(s.contentUpdatedAt).toLocaleString()}
                </Typography>
              )}
            </Stack>
            {s.lastFetchError && (
              <Typography variant="caption" color="error" noWrap title={s.lastFetchError}>
                {s.lastFetchError}
              </Typography>
            )}
          </Stack>
        ),
      },
      {
        id: 'actions',
        label: '',
        weight: 1.0,
        minWidth: 110,
        defaultWidth: 116,
        render: (s) => (
          <Stack direction="row" spacing={0.25} onClick={(e) => e.stopPropagation()}>
            {s.canEdit && s.mode !== 'manual_input' && (
              <Tooltip title={t('sources.fetchNow')}>
                <IconButton
                  size="small"
                  color="primary"
                  disabled={Boolean(fetchingIds[s.id])}
                  onClick={() => handleFetchNow(s)}
                >
                  {fetchingIds[s.id] ? <CircularProgress size={16} /> : <SyncIcon fontSize="small" />}
                </IconButton>
              </Tooltip>
            )}
            <Tooltip title={t('common.preview')}>
              <span>
                <IconButton
                  size="small"
                  color="primary"
                  disabled={!s.hasContent}
                  onClick={() => handlePreviewSource(s)}
                >
                  <VisibilityIcon fontSize="small" />
                </IconButton>
              </span>
            </Tooltip>
            {s.canEdit && (
              <IconButton size="small" color="error" onClick={() => handleDelete(s)}>
                <DeleteIcon fontSize="small" />
              </IconButton>
            )}
          </Stack>
        ),
      },
    ],
    [t, modeLabel, formatLabel, fetchingIds, handleFetchNow, handlePreviewSource, handleDelete],
  );

  return (
    <Box sx={{ height: '100%' }}>
      <ResizableTable
        columns={columns}
        rows={filteredSources}
        emptyText={t('common.empty')}
        selectable
        selectedIds={selectedIds}
        onSelectionChange={setSelectedIds}
        onRowClick={handleOpenEdit}
      />

      <SourceFormDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        onSaved={loadAll}
        initialSource={editing}
        allSources={sources}
        allSubscribeScripts={subscribeScripts}
        allSubscribePipelines={subscribePipelines}
        onScriptCreated={loadAll}
      />

      <ConversionPreviewDialog
        open={previewState.open}
        onClose={() => setPreviewState((p) => ({ ...p, open: false }))}
        title={previewState.title}
        nodes={previewState.nodes}
      />
    </Box>
  );
}
