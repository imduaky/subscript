import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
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
  List,
  ListItem,
  MenuItem,
  Select,
  Stack,
  Switch,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import VisibilityIcon from '@mui/icons-material/Visibility';
import SaveIcon from '@mui/icons-material/Save';
import { useTranslation } from 'react-i18next';
import { filterByQuery, sortItemsByLabels } from '@subscript/core';
import { useApp } from '../context/AppContext.jsx';
import { NO_PM_SLOT_PROPS } from '../utils/uiHelpers.js';
import AppDialog from '../components/AppDialog.jsx';
import ResizableTable from '../components/ResizableTable.jsx';
import DialogHeader from '../components/DialogHeader.jsx';
import BubblePickerDialog from '../components/BubblePickerDialog.jsx';
import PlainHint from '../components/PlainHint.jsx';
import LabelEditor from '../components/LabelEditor.jsx';
import ScriptFormDialog from '../components/ScriptFormDialog.jsx';
import OverrideFormDialog from '../components/OverrideFormDialog.jsx';
import PipelineConfigForm from '../components/PipelineConfigForm.jsx';
import TableToolbar from '../components/TableToolbar.jsx';
import TypeFilterSelect from '../components/TypeFilterSelect.jsx';
import { ScopeChip, createLabelsColumn } from '../components/ResourceChips.jsx';

export default function PipelinesPage() {
  const { t } = useTranslation();
  const { request, notify, setToolbarContent } = useApp();

  const [pipelines, setPipelines] = useState([]);
  const [scripts, setScripts] = useState([]);
  const [overrides, setOverrides] = useState([]);
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState('all');
  const [selectedIds, setSelectedIds] = useState([]);

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [name, setName] = useState('');
  const [kind, setKind] = useState('request'); // 'request' | 'node_group' | 'node' | 'subscribe' | 'override'
  const [description, setDescription] = useState('');
  const [labels, setLabels] = useState({});
  const [steps, setSteps] = useState([]);
  const [stepPickerOpen, setStepPickerOpen] = useState(false);

  // Inline create dialogs so users can author Request Scripts or Named Overrides directly from Pipeline page
  const [createScriptOpen, setCreateScriptOpen] = useState(false);
  const [createOverrideOpen, setCreateOverrideOpen] = useState(false);

  // Tactile drag-and-drop state for Pipeline steps
  const [draggingIdx, setDraggingIdx] = useState(null);
  const [dropTarget, setDropTarget] = useState({ idx: null, pos: 'before' });
  const [lastDroppedKey, setLastDroppedKey] = useState(null);
  const flashTimerRef = useRef(null);

  useEffect(() => () => clearTimeout(flashTimerRef.current), []);

  const triggerDropFlash = useCallback((key) => {
    if (!key) return;
    clearTimeout(flashTimerRef.current);
    setLastDroppedKey(key);
    flashTimerRef.current = setTimeout(() => setLastDroppedKey(null), 650);
  }, []);

  // End-user configuration page preview dialog (request Pipelines only)
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewTitle, setPreviewTitle] = useState('');
  const [previewScripts, setPreviewScripts] = useState([]);
  const [previewValues, setPreviewValues] = useState({});

  const loadAll = useCallback(async () => {
    try {
      const [pRes, sRes, oRes] = await Promise.all([
        request('/api/pipelines'),
        request('/api/scripts'),
        request('/api/overrides'),
      ]);
      setPipelines(pRes.pipelines || []);
      // Pipelines can NEVER contain anonymous scripts or anonymous overrides
      setScripts((sRes.scripts || []).filter((s) => !s.isAnonymous));
      setOverrides((oRes.overrides || []).filter((o) => !o.isAnonymous));
    } catch (err) {
      notify(err.message, 'error');
    }
  }, [request, notify]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const filteredPipelines = useMemo(() => {
    const byKind =
      kindFilter === 'all' ? pipelines : pipelines.filter((p) => (p.kind || 'request') === kindFilter);
    return sortItemsByLabels(filterByQuery(byKind, search));
  }, [pipelines, kindFilter, search]);

  const openCreate = useCallback(() => {
    setEditing(null);
    setName('');
    setKind('request');
    setDescription('');
    setLabels({});
    setSteps([]);
    setOpen(true);
  }, []);

  const handleBatchDelete = useCallback(async () => {
    const deletable = pipelines.filter((p) => selectedIds.includes(p.id) && p.canEdit);
    if (deletable.length === 0) return;
    if (!window.confirm(t('common.batchDeleteConfirm', { count: deletable.length }))) return;
    try {
      for (const p of deletable) {
        await request(`/api/pipelines/${p.id}`, { method: 'DELETE' });
      }
      setSelectedIds([]);
      notify(t('common.deleted'), 'success');
      await loadAll();
    } catch (err) {
      notify(err.message, 'error');
    }
  }, [pipelines, selectedIds, request, notify, t, loadAll]);

  useEffect(() => {
    setToolbarContent(
      <TableToolbar
        search={search}
        onSearchChange={setSearch}
        searchWidth={{ xs: 155, sm: 260 }}
        leftExtra={
          <TypeFilterSelect
            value={kindFilter}
            onChange={setKindFilter}
            options={[
              { value: 'request', label: t('pipelines.kindRequest') },
              { value: 'node_group', label: t('pipelines.kindNodeGroup') },
              { value: 'node', label: t('pipelines.kindNode') },
              { value: 'subscribe', label: t('pipelines.kindSubscribe') },
              { value: 'override', label: t('pipelines.kindOverride') },
            ]}
            allLabel={t('common.allTypes')}
          />
        }
        selectedCount={selectedIds.length}
        onBatchDelete={handleBatchDelete}
      >
        <Button size="small" variant="contained" startIcon={<AddIcon fontSize="small" />} onClick={openCreate}>
          {t('pipelines.createPipeline')}
        </Button>
      </TableToolbar>,
    );
    return () => setToolbarContent(null);
  }, [setToolbarContent, t, search, kindFilter, selectedIds.length, handleBatchDelete, openCreate]);

  const openEdit = (p) => {
    setEditing(p);
    setName(p.name);
    setKind(p.kind || 'request');
    setDescription(p.description || '');
    setLabels(p.labels || {});
    setSteps(p.steps || []);
    setOpen(true);
  };

  const handlePreviewSchema = useCallback(
    async ({ pipelineId, draftSteps, title }) => {
      try {
        const res = await request('/api/pipelines/preview-schema', {
          method: 'POST',
          body: pipelineId ? { pipelineId } : { steps: draftSteps },
        });
        setPreviewTitle(title || t('pipelines.previewConfigTitle'));
        setPreviewScripts(res.scripts || []);
        setPreviewValues({});
        setPreviewOpen(true);
      } catch (err) {
        notify(err.message, 'error');
      }
    },
    [request, notify, t],
  );

  const handleSave = async () => {
    try {
      const body = { name, kind, description, labels, steps };
      if (editing) await request(`/api/pipelines/${editing.id}`, { method: 'PUT', body });
      else await request('/api/pipelines', { method: 'POST', body });
      setOpen(false);
      notify(t('common.saved'), 'success');
      await loadAll();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleDelete = useCallback(
    async (p) => {
      try {
        await request(`/api/pipelines/${p.id}`, { method: 'DELETE' });
        setSelectedIds((prev) => prev.filter((id) => id !== p.id));
        notify(t('common.deleted'), 'success');
        await loadAll();
      } catch (err) {
        notify(err.message, 'error');
      }
    },
    [request, notify, t, loadAll],
  );

  const scriptById = useMemo(() => Object.fromEntries(scripts.map((s) => [s.id, s])), [scripts]);
  const overrideById = useMemo(() => Object.fromEntries(overrides.map((o) => [o.id, o])), [overrides]);

  const resolveStepName = useCallback(
    (stepId, pipeKind) => {
      if (pipeKind === 'override') {
        const ov = overrideById[stepId];
        return ov ? `${ov.name} (${ov.target})` : stepId;
      }
      return scriptById[stepId]?.name || stepId;
    },
    [scriptById, overrideById],
  );

  const pickerItems = useMemo(() => {
    if (kind === 'override') {
      return overrides.map((o) => ({
        id: o.id,
        label: o.name,
        sublabel: `${o.target} · ${(o.format || 'json').toUpperCase()}`,
        labels: o.labels || {},
      }));
    }
    return scripts
      .filter((s) => (s.scriptType || 'request') === kind)
      .map((s) => ({
        id: s.id,
        label: s.name,
        sublabel: s.sourceType === 'remote' ? t('common.remoteSource') : t('common.inlineSource'),
        labels: s.labels || {},
      }));
  }, [kind, scripts, overrides, t]);

  const moveStep = (idx, delta) => {
    const target = idx + delta;
    if (target < 0 || target >= steps.length) return;
    const movedId = steps[idx]?.scriptId;
    setSteps((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(target, 0, moved);
      return copy;
    });
    triggerDropFlash(movedId);
  };

  // Pointer drag-and-drop finalization for smooth step insertion
  useEffect(() => {
    if (draggingIdx === null) return undefined;
    const handlePointerUp = () => {
      if (draggingIdx !== null && dropTarget.idx !== null && draggingIdx !== dropTarget.idx) {
        const movedId = steps[draggingIdx]?.scriptId;
        setSteps((prev) => {
          const copy = [...prev];
          const [moved] = copy.splice(draggingIdx, 1);
          let targetIdx = dropTarget.idx;
          if (draggingIdx < targetIdx) targetIdx -= 1;
          if (dropTarget.pos === 'after') targetIdx += 1;
          copy.splice(Math.max(0, Math.min(copy.length, targetIdx)), 0, moved);
          return copy;
        });
        triggerDropFlash(movedId);
      }
      setDraggingIdx(null);
      setDropTarget({ idx: null, pos: 'before' });
    };
    window.addEventListener('pointerup', handlePointerUp);
    return () => window.removeEventListener('pointerup', handlePointerUp);
  }, [draggingIdx, dropTarget, steps, triggerDropFlash]);

  const columns = useMemo(
    () => [
      {
        id: 'name',
        label: t('common.name'),
        weight: 2,
        minWidth: 155,
        sortable: true,
        render: (p) => (
          <Stack direction="row" spacing={1} alignItems="center">
            <Typography variant="body2" fontWeight={500} noWrap>
              {p.name}
            </Typography>
            <ScopeChip isPrivate={p.isPrivate} compact />
          </Stack>
        ),
      },
      {
        id: 'kind',
        label: t('pipelines.kind'),
        weight: 1.3,
        minWidth: 120,
        sortable: true,
        render: (p) => {
          const k = p.kind || 'request';
          const colorMap = {
            request: 'info',
            node_group: 'success',
            node: 'warning',
            subscribe: 'primary',
            override: 'secondary',
          };
          const labelMap = {
            request: t('pipelines.kindRequest'),
            node_group: t('pipelines.kindNodeGroup'),
            node: t('pipelines.kindNode'),
            subscribe: t('pipelines.kindSubscribe'),
            override: t('pipelines.kindOverride'),
          };
          return (
            <Chip
              size="small"
              color={colorMap[k] || 'info'}
              variant="outlined"
              label={labelMap[k] || k}
              sx={{ height: 20, fontSize: 11 }}
            />
          );
        },
      },
      createLabelsColumn(t, setSearch, { weight: 1.8, minWidth: 120 }),
      {
        id: 'steps',
        label: t('pipelines.steps'),
        weight: 3,
        minWidth: 175,
        render: (p) => (
          <Stack direction="row" spacing={0.5} sx={{ overflow: 'hidden' }}>
            {(p.steps || []).map((st, idx) => (
              <Chip
                key={`${st.scriptId}-${idx}`}
                size="small"
                variant="outlined"
                label={`${idx + 1}. ${resolveStepName(st.scriptId, p.kind)}`}
                sx={{ height: 20, fontSize: 11, opacity: st.enabled === false ? 0.45 : 1 }}
              />
            ))}
          </Stack>
        ),
      },
      {
        id: 'actions',
        label: '',
        weight: 0.9,
        minWidth: 92,
        render: (p) => (
          <Stack direction="row" spacing={0.25} onClick={(e) => e.stopPropagation()}>
            {p.kind === 'request' && (
              <Tooltip title={t('common.preview')}>
                <IconButton
                  size="small"
                  color="primary"
                  onClick={() => handlePreviewSchema({ pipelineId: p.id, title: p.name })}
                >
                  <VisibilityIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            )}
            {p.canEdit && (
              <IconButton size="small" color="error" onClick={() => handleDelete(p)}>
                <DeleteIcon fontSize="small" />
              </IconButton>
            )}
          </Stack>
        ),
      },
    ],
    [t, resolveStepName, handlePreviewSchema, handleDelete],
  );

  return (
    <Box sx={{ height: '100%' }}>
      <ResizableTable
        columns={columns}
        rows={filteredPipelines}
        emptyText={t('common.empty')}
        selectable
        selectedIds={selectedIds}
        onSelectionChange={setSelectedIds}
        onRowClick={(p) => p.canEdit && openEdit(p)}
      />

      {/* Pipeline Create / Edit Dialog */}
      <AppDialog open={open} onClose={() => setOpen(false)} maxWidth="md" fullWidth>
        <DialogHeader
          title={editing ? t('pipelines.editPipeline') : t('pipelines.createPipeline')}
          onClose={() => setOpen(false)}
        />
        <DialogContent dividers>
          <Stack spacing={2} sx={{ pt: 0.5 }}>
            <Grid container spacing={1.5}>
              <Grid size={{ xs: 12, sm: 7 }}>
                <TextField
                  label={t('common.name')}
                  size="small"
                  fullWidth
                  required
                  slotProps={NO_PM_SLOT_PROPS}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 5 }}>
                <FormControl fullWidth size="small" required disabled={Boolean(editing)}>
                  <InputLabel>{t('pipelines.kind')}</InputLabel>
                  <Select
                    label={t('pipelines.kind')}
                    value={kind}
                    onChange={(e) => {
                      setKind(e.target.value);
                      setSteps([]);
                    }}
                  >
                    <MenuItem value="request">{t('pipelines.kindRequest')}</MenuItem>
                    <MenuItem value="node_group">{t('pipelines.kindNodeGroup')}</MenuItem>
                    <MenuItem value="node">{t('pipelines.kindNode')}</MenuItem>
                    <MenuItem value="subscribe">{t('pipelines.kindSubscribe')}</MenuItem>
                    <MenuItem value="override">{t('pipelines.kindOverride')}</MenuItem>
                  </Select>
                </FormControl>
              </Grid>
            </Grid>

            {!editing && <PlainHint>{t('pipelines.kindLockHint')}</PlainHint>}

            <TextField
              label={t('common.description')}
              size="small"
              fullWidth
              slotProps={NO_PM_SLOT_PROPS}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />

            <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1}>
              <Box>
                <Typography variant="subtitle2">
                  {t('pipelines.orderedSteps', { count: steps.length })}
                </Typography>
                {steps.length > 1 && (
                  <Typography variant="caption" color="text.secondary">
                    {t('pipelines.dragHint')}
                  </Typography>
                )}
              </Box>
              <Stack direction="row" spacing={1} flexWrap="wrap">
                {kind === 'request' && (
                  <Button
                    size="small"
                    startIcon={<VisibilityIcon fontSize="small" />}
                    onClick={() => handlePreviewSchema({ draftSteps: steps, title: name || t('pipelines.draftTitle') })}
                    disabled={steps.length === 0}
                  >
                    {t('common.preview')}
                  </Button>
                )}
                <Button
                  size="small"
                  startIcon={<AddIcon fontSize="small" />}
                  onClick={() =>
                    kind === 'override' ? setCreateOverrideOpen(true) : setCreateScriptOpen(true)
                  }
                >
                  {kind === 'override'
                    ? t('pipelines.createOverrideInline')
                    : t('pipelines.createScriptInline')}
                </Button>
                <Button size="small" variant="outlined" onClick={() => setStepPickerOpen(true)}>
                  {kind === 'override' ? t('pipelines.selectOverrides') : t('pipelines.selectScripts')}
                </Button>
              </Stack>
            </Stack>

            <List
              dense
              sx={{
                border: '1px solid',
                borderColor: 'divider',
                borderRadius: '18px',
                overflow: 'hidden',
                bgcolor: 'var(--sub-surface-low)',
                userSelect: draggingIdx !== null ? 'none' : 'auto',
              }}
            >
              {steps.length === 0 ? (
                <Box sx={{ textAlign: 'center', py: 3, color: 'text.secondary' }}>
                  {t('pipelines.noSteps')}
                </Box>
              ) : (
                steps.map((st, idx) => {
                  const isDragging = draggingIdx === idx;
                  const isDropBefore =
                    draggingIdx !== null &&
                    draggingIdx !== idx &&
                    dropTarget.idx === idx &&
                    dropTarget.pos === 'before';
                  const isDropAfter =
                    draggingIdx !== null &&
                    draggingIdx !== idx &&
                    dropTarget.idx === idx &&
                    dropTarget.pos === 'after';
                  const isFlashing = lastDroppedKey === st.scriptId;

                  return (
                    <ListItem
                      key={`${st.scriptId}-${idx}`}
                      divider={idx < steps.length - 1}
                      className={[
                        'subscript-dnd-item',
                        isDragging ? 'is-dragging' : '',
                        isDropBefore ? 'is-drop-before' : '',
                        isDropAfter ? 'is-drop-after' : '',
                        isFlashing ? 'subscript-drop-flash' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      onPointerMove={(e) => {
                        if (draggingIdx === null || draggingIdx === idx) return;
                        const rect = e.currentTarget.getBoundingClientRect();
                        const pos = e.clientY - rect.top > rect.height / 2 ? 'after' : 'before';
                        if (dropTarget.idx !== idx || dropTarget.pos !== pos) {
                          setDropTarget({ idx, pos });
                        }
                      }}
                      sx={{ display: 'flex', justifyContent: 'space-between', py: 0.75 }}
                    >
                      <Stack direction="row" spacing={1} alignItems="center">
                        <Box
                          onPointerDown={(e) => {
                            e.preventDefault();
                            setDraggingIdx(idx);
                            setDropTarget({ idx, pos: 'before' });
                          }}
                          sx={{
                            display: 'flex',
                            alignItems: 'center',
                            cursor: 'grab',
                            color: 'text.secondary',
                            touchAction: 'none',
                            '&:active': { cursor: 'grabbing' },
                          }}
                        >
                          <DragIndicatorIcon fontSize="small" />
                        </Box>
                        <Chip size="small" label={`#${idx + 1}`} color="primary" sx={{ height: 20 }} />
                        <Typography variant="body2">
                          {resolveStepName(st.scriptId, kind)}
                        </Typography>
                      </Stack>
                      <Stack direction="row" spacing={0.25} alignItems="center">
                        <Switch
                          size="small"
                          checked={st.enabled !== false}
                          onChange={(e) =>
                            setSteps((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, enabled: e.target.checked } : item)),
                            )
                          }
                        />
                        <IconButton size="small" disabled={idx === 0} onClick={() => moveStep(idx, -1)}>
                          <ArrowUpwardIcon fontSize="small" />
                        </IconButton>
                        <IconButton size="small" disabled={idx === steps.length - 1} onClick={() => moveStep(idx, 1)}>
                          <ArrowDownwardIcon fontSize="small" />
                        </IconButton>
                        <IconButton
                          size="small"
                          color="error"
                          onClick={() => setSteps((prev) => prev.filter((_, i) => i !== idx))}
                        >
                          <DeleteIcon fontSize="small" />
                        </IconButton>
                      </Stack>
                    </ListItem>
                  );
                })
              )}
            </List>

            <Divider />
            <LabelEditor labels={labels} onChange={setLabels} allItems={pipelines} />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button variant="contained" startIcon={<SaveIcon />} onClick={handleSave} disabled={!name.trim()}>
            {t('common.save')}
          </Button>
        </DialogActions>
      </AppDialog>

      <BubblePickerDialog
        open={stepPickerOpen}
        onClose={() => setStepPickerOpen(false)}
        title={kind === 'override' ? t('pipelines.selectOverrides') : t('pipelines.selectScripts')}
        items={pickerItems}
        selectedIds={steps.map((s) => s.scriptId)}
        onChange={(nextIds) => {
          const existingMap = new Map(steps.map((s) => [s.scriptId, s]));
          setSteps(nextIds.map((id) => existingMap.get(id) || { scriptId: id, enabled: true }));
        }}
      />

      {/* Quick-create Script directly from Pipeline */}
      <ScriptFormDialog
        open={createScriptOpen}
        onClose={() => setCreateScriptOpen(false)}
        defaultScriptType={kind === 'override' ? 'request' : kind}
        lockScriptType
        allScripts={scripts}
        onSaved={async (created) => {
          await loadAll();
          if (created?.id) {
            setSteps((prev) => [...prev, { scriptId: created.id, enabled: true }]);
          }
        }}
      />

      {/* Quick-create Named Override directly from Pipeline */}
      <OverrideFormDialog
        open={createOverrideOpen}
        onClose={() => setCreateOverrideOpen(false)}
        allOverrides={overrides}
        onSaved={async (created) => {
          await loadAll();
          if (created?.id) {
            setSteps((prev) => [...prev, { scriptId: created.id, enabled: true }]);
          }
        }}
      />

      {/* End-User Configuration Page Preview Dialog */}
      <AppDialog open={previewOpen} onClose={() => setPreviewOpen(false)} maxWidth="md" fullWidth>
        <DialogHeader title={`${t('common.preview')}: ${previewTitle}`} onClose={() => setPreviewOpen(false)} />
        <DialogContent dividers>
          <PipelineConfigForm
            scripts={previewScripts}
            values={previewValues}
            onChange={(scriptId, key, val) =>
              setPreviewValues((prev) => ({
                ...prev,
                [scriptId]: { ...(prev[scriptId] || {}), [key]: val },
              }))
            }
          />
        </DialogContent>
      </AppDialog>
    </Box>
  );
}
