import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Box,
  Button,
  Chip,
  DialogActions,
  DialogContent,
  FormControl,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import UploadIcon from '@mui/icons-material/Upload';
import VisibilityIcon from '@mui/icons-material/Visibility';
import { useTranslation } from 'react-i18next';
import {
  NODE_TYPE_SPECS,
  TARGET_PLATFORMS,
  detectCycles,
  parseImportText,
  filterByQuery,
  sortItemsByLabels,
} from '@subscript/core';
import { useApp } from '../context/AppContext.jsx';
import { localDb } from '../services/localDb.js';
import AppDialog from '../components/AppDialog.jsx';
import NodeFormDialog from '../components/NodeFormDialog.jsx';
import ResizableTable from '../components/ResizableTable.jsx';
import PlainHint from '../components/PlainHint.jsx';
import DialogHeader from '../components/DialogHeader.jsx';
import ConversionPreviewDialog from '../components/ConversionPreviewDialog.jsx';
import TableToolbar from '../components/TableToolbar.jsx';
import TypeFilterSelect from '../components/TypeFilterSelect.jsx';
import ClipboardActions from '../components/ClipboardActions.jsx';
import { ScopeChip, createLabelsColumn } from '../components/ResourceChips.jsx';

export default function NodesPage() {
  const { t } = useTranslation();
  const { mode, isOwner, request, notify, setToolbarContent } = useApp();
  const isBackend = mode === 'backend';

  const [nodes, setNodes] = useState([]);
  const [groups, setGroups] = useState([]);
  const [overrides, setOverrides] = useState([]);
  const [overridePipelines, setOverridePipelines] = useState([]);
  const [nodeScripts, setNodeScripts] = useState([]);
  const [nodePipelines, setNodePipelines] = useState([]);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [manualOrder, setManualOrder] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [cycleWarning, setCycleWarning] = useState(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingNode, setEditingNode] = useState(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importFormat, setImportFormat] = useState('auto');
  const [importText, setImportText] = useState('');
  const [importWarnings, setImportWarnings] = useState([]);

  const [previewState, setPreviewState] = useState({ open: false, title: '', nodes: [] });

  const loadData = useCallback(async () => {
    try {
      let nList = [];
      let gList = [];
      let oList = [];
      let opList = [];
      if (isBackend) {
        const [nRes, gRes, oRes, opRes, nsRes, npRes] = await Promise.all([
          request('/api/nodes'),
          request('/api/groups'),
          request('/api/overrides'),
          request('/api/pipelines?kind=override'),
          request('/api/scripts?scriptType=node'),
          request('/api/pipelines?kind=node'),
        ]);
        nList = nRes.nodes || [];
        gList = gRes.groups || [];
        oList = oRes.overrides || [];
        opList = opRes.pipelines || [];
        setNodeScripts(nsRes.scripts || []);
        setNodePipelines(npRes.pipelines || []);
      } else {
        [nList, gList, oList] = await Promise.all([
          localDb.list('nodes'),
          localDb.list('groups'),
          localDb.list('overrides'),
        ]);
        nList.sort(
          (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || (a.createdAt || 0) - (b.createdAt || 0),
        );
      }
      setNodes(nList);
      setGroups(gList);
      setOverrides(oList);
      setOverridePipelines(opList);

      const cycleRes = detectCycles(nList, gList);
      setCycleWarning(cycleRes.hasCycle ? cycleRes.cycles : null);
    } catch (err) {
      notify(err.message, 'error');
    }
  }, [isBackend, request, notify]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const nodeTypeOptions = useMemo(() => {
    const present = new Set(nodes.map((n) => n.type).filter(Boolean));
    return Array.from(present)
      .sort((a, b) => (NODE_TYPE_SPECS[a]?.label || a).localeCompare(NODE_TYPE_SPECS[b]?.label || b))
      .map((key) => ({ value: key, label: NODE_TYPE_SPECS[key]?.label || key }));
  }, [nodes]);

  // Default canonical label sorting (labeled items first in lexicographical key=value order)
  const filteredNodes = useMemo(() => {
    const byType = typeFilter === 'all' ? nodes : nodes.filter((n) => n.type === typeFilter);
    const matched = filterByQuery(byType, search);
    return manualOrder ? matched : sortItemsByLabels(matched);
  }, [nodes, typeFilter, search, manualOrder]);

  const selectedNodes = useMemo(() => {
    const set = new Set(selectedIds);
    return nodes.filter((n) => set.has(n.id));
  }, [nodes, selectedIds]);

  const handleBatchDelete = useCallback(async () => {
    const deletable = selectedNodes.filter((n) => n.canEdit !== false);
    if (deletable.length === 0) return;
    if (!window.confirm(t('common.batchDeleteConfirm', { count: deletable.length }))) return;
    try {
      for (const n of deletable) {
        if (isBackend) await request(`/api/nodes/${n.id}`, { method: 'DELETE' });
        else await localDb.remove('nodes', n.id);
      }
      setSelectedIds([]);
      notify(t('common.deleted'), 'success');
      await loadData();
    } catch (err) {
      notify(err.message, 'error');
    }
  }, [selectedNodes, isBackend, request, notify, t, loadData]);

  const openPreviewForNodes = useCallback(
    (targetNodes, customTitle = '') => {
      if (!targetNodes || targetNodes.length === 0) return;
      setPreviewState({
        open: true,
        title: customTitle || t('nodes.exportTitle', { count: targetNodes.length }),
        nodes: targetNodes,
      });
    },
    [t],
  );

  useEffect(() => {
    setToolbarContent(
      <TableToolbar
        search={search}
        onSearchChange={setSearch}
        searchWidth={{ xs: 155, sm: 260 }}
        leftExtra={
          nodeTypeOptions.length > 0 ? (
            <TypeFilterSelect
              value={typeFilter}
              onChange={setTypeFilter}
              options={nodeTypeOptions}
              allLabel={t('common.allTypes')}
            />
          ) : null
        }
        selectedCount={selectedIds.length}
        onBatchDelete={handleBatchDelete}
        selectionExtra={
          <>
            <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>
              {t('common.selectedCount', { count: selectedIds.length })}
            </Typography>
            <Button size="small" onClick={() => setSelectedIds([])}>
              {t('common.clearSelection')}
            </Button>
          </>
        }
      >
        <Button
          size="small"
          variant="outlined"
          startIcon={<VisibilityIcon fontSize="small" />}
          disabled={filteredNodes.length === 0}
          onClick={() =>
            openPreviewForNodes(selectedNodes.length > 0 ? selectedNodes : filteredNodes)
          }
        >
          {t('common.preview')}
          {selectedNodes.length > 0 ? ` (${selectedNodes.length})` : ''}
        </Button>

        <Button
          size="small"
          variant="outlined"
          startIcon={<UploadIcon fontSize="small" />}
          onClick={() => setImportOpen(true)}
        >
          {t('nodes.importNodes')}
        </Button>
        <Button
          size="small"
          variant="contained"
          startIcon={<AddIcon fontSize="small" />}
          onClick={() => {
            setEditingNode(null);
            setFormOpen(true);
          }}
        >
          {t('nodes.createNode')}
        </Button>
      </TableToolbar>,
    );
    return () => setToolbarContent(null);
  }, [
    setToolbarContent,
    search,
    typeFilter,
    nodeTypeOptions,
    selectedIds.length,
    selectedNodes,
    filteredNodes,
    t,
    handleBatchDelete,
    openPreviewForNodes,
  ]);

  const handleSaveNode = async (nodeData) => {
    if (isBackend) {
      const res = editingNode
        ? await request(`/api/nodes/${editingNode.id}`, { method: 'PUT', body: nodeData })
        : await request('/api/nodes', { method: 'POST', body: nodeData });
      if (res.cycleWarning) setCycleWarning(res.cycleWarning);
    } else {
      await localDb.save(
        'nodes',
        editingNode ? { ...editingNode, ...nodeData } : { ...nodeData, sortOrder: nodes.length },
      );
    }
    notify(t('common.saved'), 'success');
    await loadData();
  };

  const handleDeleteNode = useCallback(
    async (node) => {
      if (!window.confirm(t('nodes.deleteConfirm', { name: node.name }))) return;
      try {
        if (isBackend) await request(`/api/nodes/${node.id}`, { method: 'DELETE' });
        else await localDb.remove('nodes', node.id);
        setSelectedIds((prev) => prev.filter((id) => id !== node.id));
        notify(t('common.deleted'), 'success');
        await loadData();
      } catch (err) {
        notify(err.message, 'error');
      }
    },
    [isBackend, request, notify, t, loadData],
  );

  const handleReorder = async (orderedIds) => {
    setManualOrder(true);
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const reordered = orderedIds.map((id, idx) => ({ ...byId.get(id), sortOrder: idx })).filter(Boolean);
    const remaining = nodes.filter((n) => !orderedIds.includes(n.id));
    setNodes([...reordered, ...remaining]);

    try {
      if (isBackend) {
        await request('/api/nodes/reorder', { method: 'PUT', body: { orderedIds } });
      } else {
        for (const n of reordered) await localDb.save('nodes', n);
      }
    } catch (err) {
      notify(err.message, 'error');
      await loadData();
    }
  };

  const parsedImportPreview = useMemo(() => {
    if (!importOpen || !importText.trim()) return { nodes: [], warnings: [] };
    return parseImportText(importText, { format: importFormat });
  }, [importOpen, importText, importFormat]);

  const handleImportFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setImportText(String(reader.result || ''));
      setImportWarnings([]);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleImportSubmit = async () => {
    try {
      if (isBackend) {
        const res = await request('/api/nodes/import', {
          method: 'POST',
          body: { text: importText, format: importFormat },
        });
        const warnings = res.warnings || [];
        setImportWarnings(warnings);
        if (res.cycleWarning) setCycleWarning(res.cycleWarning);
        notify(t('nodes.importSuccess', { count: (res.nodes || []).length }), 'success');
        await loadData();
        if (warnings.length === 0) {
          setImportOpen(false);
          setImportText('');
        }
        return;
      }

      const parsed = parseImportText(importText, { format: importFormat });
      const warnings = parsed.warnings || [];
      setImportWarnings(warnings);
      let order = nodes.length;
      for (const n of parsed.nodes) {
        await localDb.save('nodes', { ...n, sortOrder: order });
        order += 1;
      }
      notify(t('nodes.importSuccess', { count: parsed.nodes.length }), 'success');
      await loadData();
      if (warnings.length === 0) {
        setImportOpen(false);
        setImportText('');
      }
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const columns = useMemo(
    () => [
      {
        id: 'name',
        label: t('common.name'),
        weight: 3,
        minWidth: 160,
        sortable: true,
        render: (node) => (
          <Stack direction="row" spacing={1} alignItems="center" sx={{ overflow: 'hidden' }}>
            <Typography variant="body2" fontWeight={500} noWrap>
              {node.name}
            </Typography>
            {isBackend && <ScopeChip isPrivate={node.isPrivate} compact />}
          </Stack>
        ),
      },
      {
        id: 'type',
        label: t('common.type'),
        weight: 1.3,
        minWidth: 110,
        sortable: true,
        render: (node) => (
          <Chip
            size="small"
            label={NODE_TYPE_SPECS[node.type]?.label || node.type}
            sx={{ height: 21, fontSize: 11 }}
          />
        ),
      },
      createLabelsColumn(t, setSearch, { weight: 2.6, minWidth: 140 }),
      {
        id: 'overrides',
        label: t('nav.overrides'),
        weight: 1.5,
        minWidth: 110,
        sortable: false,
        render: (node) => {
          const targets = Array.from(
            new Set([
              ...Object.keys(node.overrides || {}),
              ...Object.keys(node.anonymousOverrides || {}),
            ]),
          );
          if (targets.length === 0) return <Typography variant="caption" color="text.disabled">-</Typography>;
          return (
            <Stack direction="row" spacing={0.5}>
              {targets.map((b) => (
                <Chip key={b} size="small" variant="outlined" label={b} sx={{ height: 20, fontSize: 10.5 }} />
              ))}
            </Stack>
          );
        },
      },
      {
        id: 'actions',
        label: '',
        weight: 0.8,
        minWidth: 86,
        defaultWidth: 88,
        sortable: false,
        render: (node) => (
          <Stack direction="row" spacing={0.25} onClick={(e) => e.stopPropagation()}>
            <Tooltip title={t('common.preview')}>
              <IconButton
                size="small"
                color="primary"
                onClick={() => openPreviewForNodes([node], `${t('common.preview')}: ${node.name}`)}
              >
                <VisibilityIcon fontSize="small" />
              </IconButton>
            </Tooltip>
            <Tooltip title={t('common.delete')}>
              <span>
                <IconButton
                  size="small"
                  color="error"
                  disabled={node.canEdit === false}
                  onClick={() => handleDeleteNode(node)}
                >
                  <DeleteIcon fontSize="small" />
                </IconButton>
              </span>
            </Tooltip>
          </Stack>
        ),
      },
    ],
    [t, isBackend, openPreviewForNodes, handleDeleteNode],
  );

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      {cycleWarning && (
        <Box
          sx={{
            px: 2,
            py: 1,
            mb: 1.25,
            borderRadius: '18px',
            bgcolor: 'var(--sub-card-bg)',
            boxShadow: 'var(--sub-card-shadow)',
          }}
        >
          <PlainHint severity="error">
            {t('nodes.cyclesFound')} {cycleWarning.map((c) => c.names.join(' -> ')).join(' | ')}
          </PlainHint>
        </Box>
      )}

      <Box sx={{ flex: 1, minHeight: 0 }}>
        <ResizableTable
          columns={columns}
          rows={filteredNodes}
          emptyText={t('common.empty')}
          selectable
          selectedIds={selectedIds}
          onSelectionChange={setSelectedIds}
          onRowClick={(node) => {
            if (node.canEdit === false) return;
            setEditingNode(node);
            setFormOpen(true);
          }}
          draggableRows={!search.trim() && typeFilter === 'all'}
          onReorder={handleReorder}
        />
      </Box>

      <Box
        sx={{
          px: 1.5,
          pt: 0.75,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}
      >
        <Typography variant="caption" color="text.secondary">
          {t('nodes.gestureHint')}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {filteredNodes.length} / {nodes.length}
        </Typography>
      </Box>

      <NodeFormDialog
        open={formOpen}
        onClose={() => setFormOpen(false)}
        onSave={handleSaveNode}
        initialNode={editingNode}
        allNodes={nodes}
        allGroups={groups}
        allOverrides={overrides}
        allOverridePipelines={overridePipelines}
        allNodeScripts={nodeScripts}
        allNodePipelines={nodePipelines}
        onOverrideCreated={loadData}
        onScriptCreated={loadData}
        onOpenBatchImport={() => setImportOpen(true)}
        showPrivateWarning={isBackend && !isOwner}
      />

      <AppDialog open={importOpen} onClose={() => setImportOpen(false)} maxWidth="md" fullWidth>
        <DialogHeader title={t('nodes.importNodes')} onClose={() => setImportOpen(false)} />
        <DialogContent dividers>
          <Stack spacing={1.5}>
            {isBackend && !isOwner && (
              <PlainHint severity="warning">{t('nodes.privateWarning')}</PlainHint>
            )}
            <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap">
              <FormControl size="small" sx={{ minWidth: 210 }}>
                <InputLabel>{t('nodes.sourceFormat')}</InputLabel>
                <Select
                  label={t('nodes.sourceFormat')}
                  value={importFormat}
                  onChange={(e) => setImportFormat(e.target.value)}
                >
                  <MenuItem value="auto">{t('nodes.formatAuto')}</MenuItem>
                  <MenuItem value="internal">{t('nodes.previewInternal')}</MenuItem>
                  <MenuItem value="uri">{t('nodes.formatUri')}</MenuItem>
                  {TARGET_PLATFORMS.filter((p) => p.importSupported).map((p) => (
                    <MenuItem key={p.id} value={p.id}>
                      {p.label}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
              <Button component="label" size="small" variant="outlined" startIcon={<UploadIcon fontSize="small" />}>
                {t('nodes.importFromFile')}
                <input
                  type="file"
                  hidden
                  accept=".json,.yaml,.yml,.txt,.conf"
                  onChange={handleImportFileChange}
                />
              </Button>
              <ClipboardActions value={importText} onChange={setImportText} />
              {importText.trim() && (
                <Chip
                  size="small"
                  color={parsedImportPreview.nodes.length > 0 ? 'primary' : 'default'}
                  variant="outlined"
                  label={t('nodes.batchParsedCount', { count: parsedImportPreview.nodes.length })}
                />
              )}
            </Stack>
            <TextField
              multiline
              minRows={8}
              fullWidth
              required
              autoComplete="off"
              placeholder={t('nodes.importPlaceholder')}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
            />
            {parsedImportPreview.nodes.length > 0 && (
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, maxHeight: 92, overflowY: 'auto' }}>
                {parsedImportPreview.nodes.slice(0, 30).map((n, idx) => (
                  <Chip
                    key={`${n.name}-${idx}`}
                    size="small"
                    variant="outlined"
                    label={`${n.name} (${NODE_TYPE_SPECS[n.type]?.label || n.type})`}
                    sx={{ height: 20, fontSize: 11 }}
                  />
                ))}
                {parsedImportPreview.nodes.length > 30 && (
                  <Chip size="small" label={`+${parsedImportPreview.nodes.length - 30}`} sx={{ height: 20, fontSize: 11 }} />
                )}
              </Box>
            )}
            {(importWarnings.length > 0 || parsedImportPreview.warnings.length > 0) && (
              <PlainHint severity="warning">
                {(importWarnings.length > 0 ? importWarnings : parsedImportPreview.warnings).join(' | ')}
              </PlainHint>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button
            variant="contained"
            startIcon={<UploadIcon />}
            onClick={handleImportSubmit}
            disabled={parsedImportPreview.nodes.length === 0}
          >
            {t('common.import')}
            {parsedImportPreview.nodes.length > 0 ? ` (${parsedImportPreview.nodes.length})` : ''}
          </Button>
        </DialogActions>
      </AppDialog>

      <ConversionPreviewDialog
        open={previewState.open}
        onClose={() => setPreviewState((p) => ({ ...p, open: false }))}
        title={previewState.title}
        nodes={previewState.nodes}
        groups={groups}
        overrides={overrides}
        overridePipelines={overridePipelines}
      />
    </Box>
  );
}
