import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Box,
  Button,
  Chip,
  DialogActions,
  DialogContent,
  Divider,
  FormControl,
  Grid,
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
import SaveIcon from '@mui/icons-material/Save';
import VisibilityIcon from '@mui/icons-material/Visibility';
import { useTranslation } from 'react-i18next';
import {
  NODE_TYPE_SPECS,
  TARGET_PLATFORMS,
  filterByQuery,
  matchesLabelSelector,
  sortItemsByLabels,
} from '@subscript/core';
import { useApp } from '../context/AppContext.jsx';
import { localDb } from '../services/localDb.js';
import {
  NO_PM_SLOT_PROPS,
  extractOverrideBinding,
  formatSourceModeLabel,
  formatSubscriptionFormatLabel,
} from '../utils/uiHelpers.js';
import AppDialog from '../components/AppDialog.jsx';
import ResizableTable from '../components/ResizableTable.jsx';
import DialogHeader from '../components/DialogHeader.jsx';
import BubblePickerDialog from '../components/BubblePickerDialog.jsx';
import LabelEditor from '../components/LabelEditor.jsx';
import OverrideFormDialog from '../components/OverrideFormDialog.jsx';
import ScriptBindingPicker from '../components/ScriptBindingPicker.jsx';
import ConversionPreviewDialog from '../components/ConversionPreviewDialog.jsx';
import TableToolbar from '../components/TableToolbar.jsx';
import { createLabelsColumn } from '../components/ResourceChips.jsx';

export default function GroupsPage() {
  const { t } = useTranslation();
  const { mode, request, notify, setToolbarContent } = useApp();
  const isBackend = mode === 'backend';

  const [groups, setGroups] = useState([]);
  const [nodes, setNodes] = useState([]);
  const [sources, setSources] = useState([]);
  const [overrides, setOverrides] = useState([]);
  const [overridePipelines, setOverridePipelines] = useState([]);
  const [groupScripts, setGroupScripts] = useState([]);
  const [groupPipelines, setGroupPipelines] = useState([]);
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState([]);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [sourcePickerOpen, setSourcePickerOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [name, setName] = useState('');
  const [labels, setLabels] = useState({});
  const [nodeIds, setNodeIds] = useState([]);
  const [subscriptionIds, setSubscriptionIds] = useState([]);
  const [labelSelector, setLabelSelector] = useState('');
  const [groupOverrides, setGroupOverrides] = useState({});
  const [overrideTargetTab, setOverrideTargetTab] = useState(TARGET_PLATFORMS[0]?.id || 'sing-box');
  const [scriptBinding, setScriptBinding] = useState({
    mode: 'none',
    scriptId: '',
    pipelineId: '',
    anonymousCode: '',
  });

  // Inline Create Named Override modal
  const [createOvOpen, setCreateOvOpen] = useState(false);

  const [previewState, setPreviewState] = useState({ open: false, title: '', nodes: [] });

  const loadData = useCallback(async () => {
    try {
      if (isBackend) {
        const [gRes, nRes, sRes, oRes, opRes, gsRes, gpRes] = await Promise.all([
          request('/api/groups'),
          request('/api/nodes'),
          request('/api/sources'),
          request('/api/overrides'),
          request('/api/pipelines?kind=override'),
          request('/api/scripts?scriptType=node_group'),
          request('/api/pipelines?kind=node_group'),
        ]);
        setGroups(gRes.groups || []);
        setNodes(nRes.nodes || []);
        setSources(sRes.sources || []);
        setOverrides(oRes.overrides || []);
        setOverridePipelines(opRes.pipelines || []);
        setGroupScripts(gsRes.scripts || []);
        setGroupPipelines(gpRes.pipelines || []);
      } else {
        const [gList, nList, oList] = await Promise.all([
          localDb.list('groups'),
          localDb.list('nodes'),
          localDb.list('overrides'),
        ]);
        nList.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
        setGroups(gList);
        setNodes(nList);
        setOverrides(oList);
      }
    } catch (err) {
      notify(err.message, 'error');
    }
  }, [isBackend, request, notify]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filteredGroups = useMemo(
    () =>
      sortItemsByLabels(
        filterByQuery(groups, search, {
          getText: (g) => [g.name, g.labelSelector],
        }),
      ),
    [groups, search],
  );

  const resolveGroupNodes = useCallback(
    (staticIds, selector) => {
      const seen = new Set();
      const result = [];
      const byId = new Map(nodes.map((n) => [n.id, n]));
      for (const id of staticIds || []) {
        const found = byId.get(id);
        if (found && !seen.has(found.id)) {
          seen.add(found.id);
          result.push(found);
        }
      }
      if (selector && selector.trim()) {
        for (const n of nodes) {
          if (!seen.has(n.id) && matchesLabelSelector(n.labels, selector)) {
            seen.add(n.id);
            result.push(n);
          }
        }
      }
      return result;
    },
    [nodes],
  );

  const openGroupPreview = useCallback(
    async (groupName, staticIds, selector, subIds = []) => {
      const resolved = [...resolveGroupNodes(staticIds, selector)];
      if (isBackend && Array.isArray(subIds) && subIds.length > 0) {
        try {
          const results = await Promise.all(
            subIds.map((sid) =>
              request('/api/sources/preview', {
                method: 'POST',
                body: { sourceId: sid, bypassCache: false },
              }).catch(() => ({ nodes: [] })),
            ),
          );
          const seen = new Set(resolved.map((n) => n.id));
          for (const res of results) {
            for (const n of res.nodes || []) {
              const nid = n.nodeMeta?.id || n.id;
              if (!nid || !seen.has(nid)) {
                if (nid) seen.add(nid);
                resolved.push(n);
              }
            }
          }
        } catch (err) {
          notify(err.message, 'error');
        }
      }
      setPreviewState({
        open: true,
        title: t('groups.previewTitle', { name: groupName || t('nav.groups') }),
        nodes: resolved,
      });
    },
    [resolveGroupNodes, isBackend, request, notify, t],
  );

  const openCreate = useCallback(() => {
    setEditing(null);
    setName('');
    setLabels({});
    setNodeIds([]);
    setSubscriptionIds([]);
    setLabelSelector('');
    setGroupOverrides({});
    setScriptBinding({ mode: 'none', scriptId: '', pipelineId: '', anonymousCode: '' });
    setDialogOpen(true);
  }, []);

  const editableSelectedCount = useMemo(
    () => groups.filter((g) => selectedIds.includes(g.id) && g.canEdit !== false).length,
    [groups, selectedIds],
  );

  const handleBatchDelete = useCallback(async () => {
    const deletable = groups.filter((g) => selectedIds.includes(g.id) && g.canEdit !== false);
    if (deletable.length === 0) return;
    if (!window.confirm(t('common.batchDeleteConfirm', { count: deletable.length }))) return;
    try {
      for (const g of deletable) {
        if (isBackend) await request(`/api/groups/${g.id}`, { method: 'DELETE' });
        else await localDb.remove('groups', g.id);
      }
      setSelectedIds([]);
      notify(t('common.deleted'), 'success');
      await loadData();
    } catch (err) {
      notify(err.message, 'error');
    }
  }, [groups, selectedIds, isBackend, request, notify, t, loadData]);

  useEffect(() => {
    setToolbarContent(
      <TableToolbar
        search={search}
        onSearchChange={setSearch}
        selectedCount={editableSelectedCount}
        onBatchDelete={handleBatchDelete}
      >
        <Button size="small" variant="contained" startIcon={<AddIcon fontSize="small" />} onClick={openCreate}>
          {t('groups.createGroup')}
        </Button>
      </TableToolbar>,
    );
    return () => setToolbarContent(null);
  }, [setToolbarContent, t, search, openCreate, editableSelectedCount, handleBatchDelete]);

  const updateGroupTargetBinding = (targetId, patch) => {
    setGroupOverrides((prev) => {
      const curr = extractOverrideBinding(prev[targetId]);
      const next = { ...curr, ...patch };
      const copy = { ...prev };
      if (next.overrideIds.length === 0 && next.pipelineIds.length === 0) delete copy[targetId];
      else copy[targetId] = next;
      return copy;
    });
  };

  const handleSave = async () => {
    try {
      const payload = {
        name,
        labels,
        nodeIds,
        subscriptionIds,
        labelSelector,
        overrides: groupOverrides,
        scriptBinding,
      };
      if (isBackend) {
        if (editing) {
          await request(`/api/groups/${editing.id}`, { method: 'PUT', body: payload });
        } else {
          await request('/api/groups', { method: 'POST', body: payload });
        }
      } else {
        await localDb.save('groups', editing ? { ...editing, ...payload } : payload);
      }
      setDialogOpen(false);
      notify(t('common.saved'), 'success');
      await loadData();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleDelete = useCallback(
    async (g) => {
      try {
        if (isBackend) await request(`/api/groups/${g.id}`, { method: 'DELETE' });
        else await localDb.remove('groups', g.id);
        setSelectedIds((prev) => prev.filter((id) => id !== g.id));
        notify(t('common.deleted'), 'success');
        await loadData();
      } catch (err) {
        notify(err.message, 'error');
      }
    },
    [isBackend, request, notify, t, loadData],
  );

  const nodeNameById = useMemo(
    () => Object.fromEntries(nodes.map((n) => [n.id, n.name])),
    [nodes],
  );

  const sourceNameById = useMemo(
    () => Object.fromEntries(sources.map((s) => [s.id, s.name])),
    [sources],
  );

  const sourceBubbleItems = useMemo(
    () =>
      sources.map((s) => ({
        id: s.id,
        label: s.name,
        sublabel: s.format
          ? formatSubscriptionFormatLabel(s.format, t)
          : formatSourceModeLabel(s.mode, t),
        labels: s.labels || {},
      })),
    [sources, t],
  );

  const groupScriptPreviewContext = useMemo(
    () => ({
      group: { id: editing?.id || 'preview', name: name || 'Preview', labels },
      nodes: resolveGroupNodes(nodeIds, labelSelector),
      groups,
      overrides,
      overridePipelines,
    }),
    [editing?.id, name, labels, resolveGroupNodes, nodeIds, labelSelector, groups, overrides, overridePipelines],
  );

  const nodeBubbleItems = useMemo(
    () =>
      nodes.map((n) => ({
        id: n.id,
        label: n.name,
        sublabel: NODE_TYPE_SPECS[n.type]?.label || n.type,
        labels: n.labels || {},
      })),
    [nodes],
  );

  const columns = useMemo(
    () => [
      { id: 'name', label: t('common.name'), weight: 2, minWidth: 150, sortable: true },
      createLabelsColumn(t, setSearch),
      {
        id: 'labelSelector',
        label: t('common.labelSelector'),
        weight: 1.5,
        minWidth: 120,
        render: (g) =>
          g.labelSelector ? (
            <Chip size="small" color="info" variant="outlined" label={g.labelSelector} sx={{ height: 20, fontSize: 11 }} />
          ) : (
            <Typography variant="caption" color="text.disabled">-</Typography>
          ),
      },
      {
        id: 'members',
        label: t('nav.nodes'),
        weight: 2.7,
        minWidth: 170,
        render: (g) => {
          const resolved = resolveGroupNodes(g.staticNodeIds || g.nodeIds || [], g.labelSelector);
          const subIds = g.subscriptionIds || [];
          return (
            <Stack direction="row" spacing={0.5} sx={{ overflow: 'hidden' }}>
              {subIds.map((sid) => (
                <Chip
                  key={`src-${sid}`}
                  size="small"
                  color="primary"
                  variant="outlined"
                  label={`${t('groups.sourcePrefix')}: ${sourceNameById[sid] || sid}`}
                  sx={{ height: 20, fontSize: 11 }}
                />
              ))}
              {resolved.map((n) => (
                <Chip key={n.id} size="small" variant="outlined" label={n.name} sx={{ height: 20, fontSize: 11 }} />
              ))}
            </Stack>
          );
        },
      },
      {
        id: 'count',
        label: t('common.count'),
        weight: 0.8,
        minWidth: 80,
        sortable: true,
        sortValue: (g) => resolveGroupNodes(g.staticNodeIds || g.nodeIds || [], g.labelSelector).length,
        render: (g) => {
          const nodeCount = resolveGroupNodes(g.staticNodeIds || g.nodeIds || [], g.labelSelector).length;
          const subCount = (g.subscriptionIds || []).length;
          return (
            <Typography variant="caption" color="text.secondary">
              {t('groups.memberCount', { count: nodeCount })}
              {subCount > 0 ? ` + ${t('groups.sourceCount', { count: subCount })}` : ''}
            </Typography>
          );
        },
      },
      {
        id: 'actions',
        label: '',
        weight: 0.8,
        minWidth: 86,
        defaultWidth: 88,
        render: (g) => (
          <Stack direction="row" spacing={0.25} onClick={(e) => e.stopPropagation()}>
            <Tooltip title={t('common.preview')}>
              <IconButton
                size="small"
                color="primary"
                onClick={() =>
                  openGroupPreview(
                    g.name,
                    g.staticNodeIds || g.nodeIds || [],
                    g.labelSelector,
                    g.subscriptionIds || [],
                  )
                }
              >
                <VisibilityIcon fontSize="small" />
              </IconButton>
            </Tooltip>
            <IconButton
              size="small"
              color="error"
              disabled={g.canEdit === false}
              onClick={() => handleDelete(g)}
            >
              <DeleteIcon fontSize="small" />
            </IconButton>
          </Stack>
        ),
      },
    ],
    [t, resolveGroupNodes, openGroupPreview, handleDelete, sourceNameById],
  );

  const activeTargetOverrides = overrides.filter((o) => o.target === overrideTargetTab && !o.isAnonymous);
  const activeBinding = extractOverrideBinding(groupOverrides[overrideTargetTab]);

  return (
    <Box sx={{ height: '100%' }}>
      <ResizableTable
        columns={columns}
        rows={filteredGroups}
        emptyText={t('common.empty')}
        selectable
        selectedIds={selectedIds}
        onSelectionChange={setSelectedIds}
        onRowClick={(g) => {
          if (g.canEdit === false) return;
          setEditing(g);
          setName(g.name);
          setLabels(g.labels || {});
          setNodeIds(g.staticNodeIds || g.nodeIds || []);
          setSubscriptionIds(g.subscriptionIds || []);
          setLabelSelector(g.labelSelector || '');
          setGroupOverrides(g.overrides || {});
          setScriptBinding(
            g.scriptBinding || { mode: 'none', scriptId: '', pipelineId: '', anonymousCode: '' },
          );
          setDialogOpen(true);
        }}
      />

      <AppDialog open={dialogOpen} onClose={() => setDialogOpen(false)} maxWidth="md" fullWidth>
        <DialogHeader
          title={editing ? t('groups.editGroup') : t('groups.createGroup')}
          onClose={() => setDialogOpen(false)}
        />
        <DialogContent dividers>
          <Stack spacing={2} sx={{ pt: 0.5 }}>
            <TextField
              label={t('common.name')}
              fullWidth
              size="small"
              required
              slotProps={NO_PM_SLOT_PROPS}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />

            <Stack direction="row" justifyContent="space-between" alignItems="center">
              <Typography variant="body2" fontWeight={500}>
                {t('groups.selectNodes')}
              </Typography>
              <Stack direction="row" spacing={1}>
                <Button
                  size="small"
                  startIcon={<VisibilityIcon fontSize="small" />}
                  onClick={() => openGroupPreview(name, nodeIds, labelSelector, subscriptionIds)}
                  disabled={
                    subscriptionIds.length === 0 &&
                    resolveGroupNodes(nodeIds, labelSelector).length === 0
                  }
                >
                  {t('common.preview')}
                </Button>
                <Button size="small" variant="outlined" onClick={() => setPickerOpen(true)}>
                  {t('nodes.pickMembers')} ({nodeIds.length}{labelSelector ? ` + ${labelSelector}` : ''})
                </Button>
              </Stack>
            </Stack>

            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
              {labelSelector && (
                <Chip
                  size="small"
                  color="info"
                  label={`${t('common.labels')}: ${labelSelector}`}
                  onDelete={() => setLabelSelector('')}
                />
              )}
              {nodeIds.map((id) => (
                <Chip
                  key={id}
                  size="small"
                  variant="outlined"
                  label={nodeNameById[id] || id}
                  onDelete={() => setNodeIds((prev) => prev.filter((x) => x !== id))}
                />
              ))}
            </Box>

            {isBackend && (
              <Box>
                <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 0.75 }}>
                  <Typography variant="body2" fontWeight={500}>
                    {t('groups.selectSources')}
                  </Typography>
                  <Button size="small" variant="outlined" onClick={() => setSourcePickerOpen(true)}>
                    {t('common.select')} ({subscriptionIds.length})
                  </Button>
                </Stack>
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
                  {subscriptionIds.map((sid) => (
                    <Chip
                      key={sid}
                      size="small"
                      color="primary"
                      variant="outlined"
                      label={sourceNameById[sid] || sid}
                      onDelete={() => setSubscriptionIds((prev) => prev.filter((x) => x !== sid))}
                    />
                  ))}
                </Box>
              </Box>
            )}

            <Divider />

            {/* Group-level Named Overrides & Override Pipelines (with inline Named Override creation) */}
            <Box>
              <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.25 }}>
                <Typography variant="subtitle2" fontWeight={600}>
                  {t('groups.groupOverrides')}
                </Typography>
                <Button
                  size="small"
                  startIcon={<AddIcon fontSize="small" />}
                  onClick={() => setCreateOvOpen(true)}
                >
                  {t('nodes.createNamedOverrideInline')}
                </Button>
              </Stack>
              <Grid container spacing={1.5}>
                <Grid size={{ xs: 12, sm: 4 }}>
                  <FormControl fullWidth size="small">
                    <InputLabel>{t('overrides.target')}</InputLabel>
                    <Select
                      label={t('overrides.target')}
                      value={overrideTargetTab}
                      onChange={(e) => setOverrideTargetTab(e.target.value)}
                    >
                      {TARGET_PLATFORMS.map((p) => (
                        <MenuItem key={p.id} value={p.id}>
                          {p.label}
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                </Grid>
                <Grid size={{ xs: 12, sm: isBackend ? 4 : 8 }}>
                  <FormControl fullWidth size="small">
                    <InputLabel>{t('nodes.namedOverride')}</InputLabel>
                    <Select
                      multiple
                      label={t('nodes.namedOverride')}
                      value={activeBinding.overrideIds}
                      onChange={(e) =>
                        updateGroupTargetBinding(overrideTargetTab, { overrideIds: e.target.value })
                      }
                      renderValue={(vals) => (
                        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                          {vals.map((id) => (
                            <Chip
                              key={id}
                              size="small"
                              label={activeTargetOverrides.find((o) => o.id === id)?.name || id}
                              sx={{ height: 20, fontSize: 11 }}
                            />
                          ))}
                        </Box>
                      )}
                    >
                      {activeTargetOverrides.map((ov) => (
                        <MenuItem key={ov.id} value={ov.id}>
                          {ov.name} ({(ov.format || 'json').toUpperCase()})
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                </Grid>
                {isBackend && (
                  <Grid size={{ xs: 12, sm: 4 }}>
                    <FormControl fullWidth size="small">
                      <InputLabel>{t('nodes.overridePipelines')}</InputLabel>
                      <Select
                        multiple
                        label={t('nodes.overridePipelines')}
                        value={activeBinding.pipelineIds}
                        onChange={(e) =>
                          updateGroupTargetBinding(overrideTargetTab, { pipelineIds: e.target.value })
                        }
                        renderValue={(vals) => (
                          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                            {vals.map((id) => (
                              <Chip
                                key={id}
                                size="small"
                                color="primary"
                                variant="outlined"
                                label={overridePipelines.find((p) => p.id === id)?.name || id}
                                sx={{ height: 20, fontSize: 11 }}
                              />
                            ))}
                          </Box>
                        )}
                      >
                        {overridePipelines.map((p) => (
                          <MenuItem key={p.id} value={p.id}>
                            {p.name}
                          </MenuItem>
                        ))}
                      </Select>
                    </FormControl>
                  </Grid>
                )}
              </Grid>
            </Box>

            <Divider />
            <LabelEditor labels={labels} onChange={setLabels} allItems={groups} />

            {isBackend && (
              <Box>
                <Divider sx={{ mb: 1.5 }} />
                <ScriptBindingPicker
                  kind="node_group"
                  value={scriptBinding}
                  onChange={setScriptBinding}
                  scripts={groupScripts}
                  pipelines={groupPipelines}
                  onScriptCreated={loadData}
                  previewContext={groupScriptPreviewContext}
                />
              </Box>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button variant="contained" startIcon={<SaveIcon />} onClick={handleSave} disabled={!name.trim()}>
            {t('common.save')}
          </Button>
        </DialogActions>
      </AppDialog>

      <BubblePickerDialog
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        title={t('nodes.pickMembers')}
        items={nodeBubbleItems}
        selectedIds={nodeIds}
        onChange={setNodeIds}
        enableLabelSelector
        labelSelector={labelSelector}
        onLabelSelectorChange={setLabelSelector}
      />

      <BubblePickerDialog
        open={sourcePickerOpen}
        onClose={() => setSourcePickerOpen(false)}
        title={t('groups.selectSources')}
        items={sourceBubbleItems}
        selectedIds={subscriptionIds}
        onChange={setSubscriptionIds}
      />

      <OverrideFormDialog
        open={createOvOpen}
        onClose={() => setCreateOvOpen(false)}
        defaultTarget={overrideTargetTab}
        allOverrides={overrides}
        onSaved={async (created) => {
          await loadData();
          if (created?.id) {
            setGroupOverrides((prev) => {
              const curr = extractOverrideBinding(prev[created.target]);
              if (curr.overrideIds.includes(created.id)) return prev;
              return {
                ...prev,
                [created.target]: {
                  ...curr,
                  overrideIds: [...curr.overrideIds, created.id],
                },
              };
            });
          }
        }}
      />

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
