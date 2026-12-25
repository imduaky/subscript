import React, { useState, useEffect, useMemo } from 'react';
import {
  Box,
  Button,
  Checkbox,
  Chip,
  Divider,
  FormControl,
  FormControlLabel,
  Grid,
  IconButton,
  InputLabel,
  MenuItem,
  Modal,
  Paper,
  Select,
  Stack,
  Switch,
  TextField,
  Typography,
  useMediaQuery,
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import CloseIcon from '@mui/icons-material/Close';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import AddIcon from '@mui/icons-material/Add';
import SaveIcon from '@mui/icons-material/Save';
import VisibilityIcon from '@mui/icons-material/Visibility';
import yaml from 'js-yaml';
import { useTranslation } from 'react-i18next';
import {
  NODE_TYPE_SPECS,
  SUPPORTED_NODE_TYPES,
  TARGET_PLATFORMS,
  TRANSPORT_TYPES,
  getPlatformDefaultVersion,
  validateAndNormalizeNode,
} from '@subscript/core';
import { useApp } from '../context/AppContext.jsx';
import { NO_PM_SLOT_PROPS, extractOverrideBinding } from '../utils/uiHelpers.js';
import FieldHint from './FieldHint.jsx';
import PlainHint from './PlainHint.jsx';
import BubblePickerDialog from './BubblePickerDialog.jsx';
import LabelEditor from './LabelEditor.jsx';
import OverrideFormDialog, { OVERRIDE_TEMPLATES } from './OverrideFormDialog.jsx';
import ScriptBindingPicker from './ScriptBindingPicker.jsx';
import CodeWorkspaceDialog from './CodeWorkspaceDialog.jsx';
import { buildConversionPreview } from './ConversionPreviewDialog.jsx';
import NodeTypePicker from './node-form/NodeTypePicker.jsx';
import NodeProtocolFields from './node-form/NodeProtocolFields.jsx';
import { renderNodeSidePanel } from './node-form/NodeSidePanels.jsx';
import {
  buildDefaultsForType,
  buildInitialDraft,
  buildMuxUotHint,
  formatMemberKey,
  nextLocalUid,
  parseMemberKey,
  serializeAnonEntry,
} from './node-form/nodeFormUtils.js';
import '../styles/sidepanel.css';

/**
 * Node Create/Edit Dialog:
 * - Creation starts with a decoupled NodeTypePicker (grouped protocols + Batch Import entry),
 *   then transitions into the protocol editor.
 * - Multi-window left side-panel stack on desktop; full-screen sub-pages on mobile.
 * - Only closes via top-right close button or Save (backdrop click & Escape disabled).
 */
export default function NodeFormDialog({
  open,
  onClose,
  onSave,
  initialNode,
  allNodes = [],
  allGroups = [],
  allOverrides = [],
  allOverridePipelines = [],
  allNodeScripts = [],
  allNodePipelines = [],
  onOverrideCreated,
  onScriptCreated,
  onOpenBatchImport,
  showPrivateWarning = false,
}) {
  const { t } = useTranslation();
  const { mode, notify } = useApp();
  const isBackend = mode === 'backend';
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));

  const [step, setStep] = useState(initialNode ? 'edit' : 'choose-type');
  const [draft, setDraft] = useState(() => buildInitialDraft(initialNode));
  const [errorMsg, setErrorMsg] = useState('');

  const [openPanels, setOpenPanels] = useState([]);
  const [previewTarget, setPreviewTarget] = useState('internal');
  const [previewChannel, setPreviewChannel] = useState('stable');
  const [previewVersion, setPreviewVersion] = useState('');
  const [previewEnableOverride, setPreviewEnableOverride] = useState(true);

  const [addingOverrideTarget, setAddingOverrideTarget] = useState(
    TARGET_PLATFORMS[0]?.id || 'sing-box',
  );
  const [anonDraftLists, setAnonDraftLists] = useState({});
  const [anonParseErrors, setAnonParseErrors] = useState({});
  const [anonModeByTarget, setAnonModeByTarget] = useState({});

  const [createOvOpen, setCreateOvOpen] = useState(false);
  const [createOvTarget, setCreateOvTarget] = useState(TARGET_PLATFORMS[0]?.id || 'sing-box');
  const [memberPickerOpen, setMemberPickerOpen] = useState(false);
  const [anonOvEditor, setAnonOvEditor] = useState({ open: false, targetId: '', index: 0 });

  useEffect(() => {
    if (open) {
      setStep(initialNode ? 'edit' : 'choose-type');
      setDraft(buildInitialDraft(initialNode));
      setErrorMsg('');
      setOpenPanels([]);
      setAnonDraftLists({});
      setAnonParseErrors({});
      setAnonModeByTarget({});
    }
  }, [open, initialNode]);

  const spec = NODE_TYPE_SPECS[draft.type] || NODE_TYPE_SPECS.shadowsocks;

  const openPanel = (panelId) => {
    setOpenPanels((prev) => (prev.includes(panelId) ? prev : [...prev, panelId]));
  };
  const closePanel = (panelId) => {
    setOpenPanels((prev) => prev.filter((id) => id !== panelId));
  };
  const togglePanel = (panelId) => {
    setOpenPanels((prev) =>
      prev.includes(panelId) ? prev.filter((id) => id !== panelId) : [...prev, panelId],
    );
  };

  const updateConfig = (key, value) => {
    setDraft((prev) => ({
      ...prev,
      config: { ...prev.config, [key]: value },
    }));
  };

  const updateTls = (patch) => {
    setDraft((prev) => ({
      ...prev,
      config: {
        ...prev.config,
        tls: { ...(prev.config.tls || {}), ...patch },
      },
    }));
  };

  const handleTypeChange = (nextType) => {
    setDraft((prev) => ({ ...prev, type: nextType, config: buildDefaultsForType(nextType) }));
    setOpenPanels((prev) => prev.filter((id) => id === 'preview'));
  };

  const handlePickInitialType = (typeKey) => {
    setDraft(buildInitialDraft(null, typeKey));
    setErrorMsg('');
    setStep('edit');
  };

  const handleMuxToggle = (checked) => {
    setDraft((prev) => ({
      ...prev,
      config: {
        ...prev.config,
        multiplex: {
          protocol: 'h2mux',
          max_connections: 4,
          min_streams: 4,
          ...(prev.config.multiplex || {}),
          enabled: checked,
        },
        ...(checked && spec.supportsUot
          ? { udp_over_tcp: { ...(prev.config.udp_over_tcp || {}), enabled: false } }
          : {}),
      },
    }));
    if (checked) {
      if (spec.supportsUot) closePanel('uot');
      openPanel('mux');
    } else {
      closePanel('mux');
    }
  };

  const handleUotToggle = (checked) => {
    setDraft((prev) => ({
      ...prev,
      config: {
        ...prev.config,
        udp_over_tcp: {
          version: 2,
          ...(prev.config.udp_over_tcp || {}),
          enabled: checked,
        },
        ...(checked && spec.supportsMux
          ? { multiplex: { ...(prev.config.multiplex || {}), enabled: false } }
          : {}),
      },
    }));
    if (checked) {
      if (spec.supportsMux) closePanel('mux');
      openPanel('uot');
    } else {
      closePanel('uot');
    }
  };

  const configuredOverrideTargets = useMemo(() => {
    const set = new Set([
      ...Object.keys(draft.overrides || {}),
      ...Object.keys(draft.anonymousOverrides || {}),
    ]);
    return Array.from(set);
  }, [draft.overrides, draft.anonymousOverrides]);

  const syncAnonListToDraft = (targetId, list) => {
    setAnonDraftLists((prev) => ({ ...prev, [targetId]: list }));
    const parsedItems = [];
    let firstErr = '';
    for (const item of list) {
      const trimmed = String(item.text || '').trim();
      if (!trimmed) continue;
      if (item.format === 'js') {
        parsedItems.push({ format: 'js', content: trimmed });
      } else {
        try {
          const loaded = yaml.load(trimmed);
          const obj = loaded === undefined || loaded === null ? {} : loaded;
          if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
            if (!firstErr) firstErr = t('overrides.invalidObject');
          } else {
            parsedItems.push({ format: item.format, content: obj });
          }
        } catch (err) {
          if (!firstErr) firstErr = err.message;
        }
      }
    }
    setAnonParseErrors((prev) => ({ ...prev, [targetId]: firstErr }));
    if (firstErr) return;

    setDraft((prev) => {
      const nextAnon = { ...(prev.anonymousOverrides || {}) };
      if (parsedItems.length === 0) delete nextAnon[targetId];
      else if (parsedItems.length === 1) nextAnon[targetId] = parsedItems[0];
      else nextAnon[targetId] = parsedItems;
      return { ...prev, anonymousOverrides: nextAnon };
    });
  };

  const openOverridePanelForTarget = (targetId) => {
    const existingAnon = draft.anonymousOverrides?.[targetId];
    const rawArr = Array.isArray(existingAnon) ? existingAnon : existingAnon ? [existingAnon] : [];
    const existingNamed = extractOverrideBinding(draft.overrides?.[targetId]);
    const hasNamed = existingNamed.overrideIds.length > 0 || existingNamed.pipelineIds.length > 0;
    const hasAnon = rawArr.length > 0;

    if (anonDraftLists[targetId] === undefined) {
      setAnonDraftLists((prev) => ({
        ...prev,
        [targetId]: rawArr.map(serializeAnonEntry),
      }));
    }
    if (anonModeByTarget[targetId] === undefined) {
      setAnonModeByTarget((prev) => ({
        ...prev,
        [targetId]: hasAnon && !hasNamed,
      }));
    }
    openPanel(`override:${targetId}`);
  };

  const toggleTargetAnonMode = (targetId, enabled) => {
    setAnonModeByTarget((prev) => ({ ...prev, [targetId]: enabled }));
    if (enabled) {
      setDraft((prev) => {
        const nextOv = { ...(prev.overrides || {}) };
        delete nextOv[targetId];
        return { ...prev, overrides: nextOv };
      });
      const existingList = anonDraftLists[targetId] || [];
      if (existingList.length === 0) {
        syncAnonListToDraft(targetId, [
          { _uid: nextLocalUid('anon'), format: 'js', text: OVERRIDE_TEMPLATES.js },
        ]);
      } else {
        syncAnonListToDraft(targetId, existingList);
      }
    } else {
      setAnonDraftLists((prev) => ({ ...prev, [targetId]: [] }));
      setAnonParseErrors((prev) => ({ ...prev, [targetId]: '' }));
      setDraft((prev) => {
        const nextAnon = { ...(prev.anonymousOverrides || {}) };
        delete nextAnon[targetId];
        return { ...prev, anonymousOverrides: nextAnon };
      });
    }
  };

  const updateTargetBinding = (targetId, patch) => {
    setDraft((prev) => {
      const curr = extractOverrideBinding(prev.overrides?.[targetId]);
      const nextBinding = { ...curr, ...patch };
      const nextOverrides = { ...(prev.overrides || {}) };
      if (nextBinding.overrideIds.length === 0 && nextBinding.pipelineIds.length === 0) {
        delete nextOverrides[targetId];
      } else if (nextBinding.pipelineIds.length === 0 && nextBinding.overrideIds.length === 1) {
        nextOverrides[targetId] = nextBinding.overrideIds[0];
      } else {
        nextOverrides[targetId] = nextBinding;
      }
      return { ...prev, overrides: nextOverrides };
    });
  };

  const handleSubmit = async () => {
    const activeAnonError = Object.values(anonParseErrors).find(Boolean);
    if (activeAnonError) {
      setErrorMsg(activeAnonError);
      return;
    }

    // Strip internal UI keys (`_uid`) from WireGuard peers before persisting
    const sanitized = structuredClone(draft);
    if (Array.isArray(sanitized.config?.peers)) {
      sanitized.config.peers = sanitized.config.peers.map(({ _uid, ...rest }) => rest);
    }

    const res = validateAndNormalizeNode(sanitized);
    if (!res.valid) {
      setErrorMsg(res.errors.join('; '));
      return;
    }
    try {
      await onSave(res.node);
      onClose();
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const livePreview = useMemo(() => {
    if (!openPanels.includes('preview')) return null;
    const candidate = { ...draft, name: draft.name?.trim() || 'Preview-Node' };
    const isStrategy = candidate.type === 'selector' || candidate.type === 'urltest';
    const previewNodes = isStrategy
      ? [candidate, ...allNodes.filter((n) => n.id !== candidate.id)]
      : [candidate];
    return buildConversionPreview({
      nodes: previewNodes,
      target: previewTarget,
      channel: previewChannel,
      version: previewVersion,
      enableOverride: previewEnableOverride,
      groups: allGroups,
      overrides: allOverrides,
      overridePipelines: allOverridePipelines,
    });
  }, [
    openPanels,
    draft,
    allNodes,
    allGroups,
    allOverrides,
    allOverridePipelines,
    previewTarget,
    previewChannel,
    previewVersion,
    previewEnableOverride,
  ]);

  const memberBubbleItems = useMemo(() => {
    const nodeItems = allNodes
      .filter((n) => n.id !== draft.id)
      .map((n) => ({
        id: `node:${n.id}`,
        label: n.name,
        sublabel: NODE_TYPE_SPECS[n.type]?.label || n.type,
        labels: n.labels || {},
      }));
    const groupItems = allGroups.map((g) => ({
      id: `group:${g.id}`,
      label: `[${t('nodes.groupPrefix')}] ${g.name}`,
      sublabel: t('groups.memberCount', { count: (g.nodeIds || []).length }),
      labels: g.labels || {},
    }));
    return [...groupItems, ...nodeItems];
  }, [allNodes, allGroups, draft.id, t]);

  const selectedMemberKeys = useMemo(() => {
    const members = Array.isArray(draft.config.members) ? draft.config.members : [];
    return members.map(formatMemberKey);
  }, [draft.config.members]);

  const sidePanelCtx = {
    t,
    notify,
    isBackend,
    draft,
    updateConfig,
    updateTls,
    previewTarget,
    setPreviewTarget: (nextTarget) => {
      setPreviewTarget(nextTarget);
      setPreviewChannel('stable');
      setPreviewVersion(
        nextTarget === 'internal' ? '' : getPlatformDefaultVersion(nextTarget, 'stable'),
      );
    },
    previewChannel,
    setPreviewChannel: (nextCh) => {
      setPreviewChannel(nextCh);
      setPreviewVersion(getPlatformDefaultVersion(previewTarget, nextCh));
    },
    previewVersion,
    setPreviewVersion,
    previewEnableOverride,
    setPreviewEnableOverride,
    livePreview,
    addingOverrideTarget,
    setAddingOverrideTarget,
    closePanel,
    openOverridePanelForTarget,
    allOverrides,
    allOverridePipelines,
    anonDraftLists,
    anonParseErrors,
    anonModeByTarget,
    toggleTargetAnonMode,
    syncAnonListToDraft,
    updateTargetBinding,
    onRequestCreateNamedOverride: (targetId) => {
      setCreateOvTarget(targetId);
      setCreateOvOpen(true);
    },
    onOpenAnonOverrideEditor: (targetId, index) => {
      setAnonOvEditor({ open: true, targetId, index });
    },
  };

  const isChoosingType = !initialNode && step === 'choose-type';
  const mobileActivePanelId =
    isMobile && !isChoosingType && openPanels.length > 0
      ? openPanels[openPanels.length - 1]
      : null;
  const mobileActivePanel = mobileActivePanelId
    ? renderNodeSidePanel(mobileActivePanelId, sidePanelCtx)
    : null;

  return (
    <>
      <Modal
        open={open}
        disableAutoFocus
        disableRestoreFocus
        disableEscapeKeyDown
        onClose={(_, reason) => {
          if (reason === 'backdropClick' || reason === 'escapeKeyDown') return;
          onClose();
        }}
        sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}
      >
        <Box className="subscript-dialog-workspace" tabIndex={-1}>
          {/* Desktop multi-window side panel stack (never mounted on mobile) */}
          {!isMobile && !isChoosingType && (
            <Box className={`subscript-side-stack ${openPanels.length > 0 ? 'has-panels' : ''}`}>
              {openPanels.map((pid) => {
                const rendered = renderNodeSidePanel(pid, sidePanelCtx);
                if (!rendered) return null;
                return (
                  <Paper key={pid} elevation={10} className="subscript-side-window">
                    <Box
                      sx={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        px: 2,
                        py: 1,
                        borderBottom: '1px solid',
                        borderColor: 'divider',
                      }}
                    >
                      <Typography variant="subtitle2" fontWeight={600}>
                        {rendered.title}
                      </Typography>
                      <IconButton size="small" onClick={() => closePanel(pid)}>
                        <CloseIcon fontSize="small" />
                      </IconButton>
                    </Box>
                    <Box sx={{ p: 2, overflowY: 'auto', maxHeight: '60vh' }}>{rendered.body}</Box>
                  </Paper>
                );
              })}
            </Box>
          )}

          {/* Main Dialog Card */}
          <Paper elevation={12} className="subscript-main-dialog-card">
            {mobileActivePanel ? (
              <>
                <Box
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1,
                    px: 1.5,
                    py: 1.25,
                    borderBottom: '1px solid',
                    borderColor: 'divider',
                  }}
                >
                  <IconButton size="small" onClick={() => closePanel(mobileActivePanelId)}>
                    <ArrowBackIcon fontSize="small" />
                  </IconButton>
                  <Typography variant="subtitle1" fontWeight={600}>
                    {mobileActivePanel.title}
                  </Typography>
                </Box>
                <Box sx={{ p: 2, overflowY: 'auto', flex: 1 }}>{mobileActivePanel.body}</Box>
              </>
            ) : isChoosingType ? (
              <>
                <Box
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    px: 2.5,
                    py: 1.4,
                    borderBottom: '1px solid',
                    borderColor: 'divider',
                  }}
                >
                  <Typography variant="h6">{t('nodes.chooseTypeTitle')}</Typography>
                  <IconButton size="small" onClick={onClose}>
                    <CloseIcon fontSize="small" />
                  </IconButton>
                </Box>
                <Box sx={{ p: 2.5, overflowY: 'auto', flex: 1 }}>
                  <NodeTypePicker
                    onSelectType={handlePickInitialType}
                    onOpenBatchImport={
                      onOpenBatchImport
                        ? () => {
                            onClose();
                            onOpenBatchImport();
                          }
                        : null
                    }
                  />
                </Box>
              </>
            ) : (
              <>
                <Box
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    px: 2.5,
                    py: 1.4,
                    borderBottom: '1px solid',
                    borderColor: 'divider',
                  }}
                >
                  <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                    {!initialNode && (
                      <IconButton
                        size="small"
                        onClick={() => {
                          setOpenPanels([]);
                          setStep('choose-type');
                        }}
                        title={t('nodes.changeType')}
                      >
                        <ArrowBackIcon fontSize="small" />
                      </IconButton>
                    )}
                    <Typography variant="h6">
                      {initialNode ? t('nodes.editNode') : t('nodes.createNode')}
                    </Typography>
                    <Button
                      size="small"
                      variant={openPanels.includes('preview') ? 'contained' : 'outlined'}
                      startIcon={<VisibilityIcon fontSize="small" />}
                      onClick={() => togglePanel('preview')}
                    >
                      {t('nodes.livePreviewTitle')}
                    </Button>
                  </Stack>
                  <IconButton size="small" onClick={onClose}>
                    <CloseIcon fontSize="small" />
                  </IconButton>
                </Box>

                <Box sx={{ p: 2.5, overflowY: 'auto', flex: 1 }}>
                  <Stack spacing={2.25}>
                    {showPrivateWarning && (
                      <PlainHint severity="warning">{t('nodes.privateWarning')}</PlainHint>
                    )}
                    {errorMsg && <PlainHint severity="error">{errorMsg}</PlainHint>}

                    <Grid container spacing={1.5}>
                      <Grid size={{ xs: 12, sm: 7 }}>
                        <TextField
                          label={t('common.name')}
                          fullWidth
                          size="small"
                          required
                          slotProps={NO_PM_SLOT_PROPS}
                          value={draft.name}
                          onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value }))}
                        />
                      </Grid>
                      <Grid size={{ xs: 12, sm: 5 }}>
                        <FormControl fullWidth size="small" required>
                          <InputLabel>{t('common.type')}</InputLabel>
                          <Select
                            label={t('common.type')}
                            value={draft.type}
                            onChange={(e) => handleTypeChange(e.target.value)}
                          >
                            {SUPPORTED_NODE_TYPES.map((typeKey) => (
                              <MenuItem key={typeKey} value={typeKey}>
                                {NODE_TYPE_SPECS[typeKey].label}
                              </MenuItem>
                            ))}
                          </Select>
                        </FormControl>
                      </Grid>
                    </Grid>

                    <NodeProtocolFields
                      spec={spec}
                      draft={draft}
                      updateConfig={updateConfig}
                      selectedMemberKeys={selectedMemberKeys}
                      memberBubbleItems={memberBubbleItems}
                      onOpenMemberPicker={() => setMemberPickerOpen(true)}
                    />

                    {/* TLS / Transport / Multiplex / UoT */}
                    {(spec.supportsTls ||
                      spec.supportsTransport ||
                      spec.supportsMux ||
                      spec.supportsUot) && (
                      <Box>
                        <Divider sx={{ mb: 1.5 }} />
                        <Stack spacing={1.5}>
                          {spec.supportsTls && (
                            <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap">
                              <FormControlLabel
                                control={
                                  <Switch
                                    size="small"
                                    checked={Boolean(draft.config.tls?.enabled)}
                                    onChange={(e) => {
                                      updateTls({ enabled: e.target.checked });
                                      if (e.target.checked) openPanel('tls');
                                      else closePanel('tls');
                                    }}
                                  />
                                }
                                label={t('nodes.tlsSettings')}
                              />
                              <Button
                                size="small"
                                variant="outlined"
                                onClick={() => openPanel('tls')}
                              >
                                {t('common.edit')}
                              </Button>
                              {draft.config.tls?.reality?.enabled && (
                                <Chip size="small" color="primary" variant="outlined" label="Reality" />
                              )}
                              {draft.config.tls?.ech?.enabled && (
                                <Chip size="small" color="info" variant="outlined" label="ECH" />
                              )}
                            </Stack>
                          )}

                          {spec.supportsTransport && (
                            <Grid container spacing={1.5}>
                              <Grid size={{ xs: 12, sm: 4 }}>
                                <FormControl fullWidth size="small">
                                  <InputLabel>{t('nodes.transportSettings')}</InputLabel>
                                  <Select
                                    label={t('nodes.transportSettings')}
                                    value={draft.config.transport?.type || ''}
                                    onChange={(e) =>
                                      updateConfig('transport', {
                                        ...(draft.config.transport || {}),
                                        type: e.target.value,
                                      })
                                    }
                                  >
                                    {TRANSPORT_TYPES.map((tt) => (
                                      <MenuItem key={tt} value={tt}>
                                        {tt || t('nodes.transportNone')}
                                      </MenuItem>
                                    ))}
                                  </Select>
                                </FormControl>
                              </Grid>
                              {draft.config.transport?.type && (
                                <>
                                  <Grid size={{ xs: 12, sm: 4 }}>
                                    <TextField
                                      fullWidth
                                      size="small"
                                      label={
                                        draft.config.transport.type === 'grpc'
                                          ? 'service_name'
                                          : 'path'
                                      }
                                      slotProps={NO_PM_SLOT_PROPS}
                                      value={
                                        draft.config.transport.type === 'grpc'
                                          ? draft.config.transport.service_name || ''
                                          : draft.config.transport.path || ''
                                      }
                                      onChange={(e) =>
                                        updateConfig('transport', {
                                          ...draft.config.transport,
                                          [draft.config.transport.type === 'grpc'
                                            ? 'service_name'
                                            : 'path']: e.target.value,
                                        })
                                      }
                                    />
                                  </Grid>
                                  <Grid size={{ xs: 12, sm: 4 }}>
                                    <TextField
                                      fullWidth
                                      size="small"
                                      label="Host"
                                      slotProps={NO_PM_SLOT_PROPS}
                                      value={draft.config.transport.host || ''}
                                      onChange={(e) =>
                                        updateConfig('transport', {
                                          ...draft.config.transport,
                                          host: e.target.value,
                                        })
                                      }
                                    />
                                  </Grid>
                                </>
                              )}
                            </Grid>
                          )}

                          {(spec.supportsMux || spec.supportsUot) && (
                            <Stack
                              direction={{ xs: 'column', sm: 'row' }}
                              spacing={2}
                              alignItems="flex-start"
                            >
                              {spec.supportsMux && (
                                <Stack direction="row" spacing={1} alignItems="center">
                                  <FormControlLabel
                                    control={
                                      <Checkbox
                                        size="small"
                                        checked={Boolean(draft.config.multiplex?.enabled)}
                                        onChange={(e) => handleMuxToggle(e.target.checked)}
                                      />
                                    }
                                    label={
                                      <FieldHint
                                        label="Multiplex"
                                        description={buildMuxUotHint('mux', spec, t)}
                                      />
                                    }
                                  />
                                  <Button size="small" onClick={() => openPanel('mux')}>
                                    {t('common.edit')}
                                  </Button>
                                </Stack>
                              )}
                              {spec.supportsUot && (
                                <Stack direction="row" spacing={1} alignItems="center">
                                  <FormControlLabel
                                    control={
                                      <Checkbox
                                        size="small"
                                        checked={Boolean(draft.config.udp_over_tcp?.enabled)}
                                        onChange={(e) => handleUotToggle(e.target.checked)}
                                      />
                                    }
                                    label={
                                      <FieldHint
                                        label="UDP over TCP"
                                        description={buildMuxUotHint('uot', spec, t)}
                                      />
                                    }
                                  />
                                  <Button size="small" onClick={() => openPanel('uot')}>
                                    {t('common.edit')}
                                  </Button>
                                </Stack>
                              )}
                            </Stack>
                          )}
                        </Stack>
                      </Box>
                    )}

                    <Box>
                      <Divider sx={{ mb: 1.5 }} />
                      <LabelEditor
                        labels={draft.labels}
                        onChange={(nextLabels) => setDraft((p) => ({ ...p, labels: nextLabels }))}
                        allItems={allNodes}
                      />
                    </Box>

                    {/* Extensible Platform Overrides */}
                    <Box>
                      <Divider sx={{ mb: 1.5 }} />
                      <Stack
                        direction="row"
                        justifyContent="space-between"
                        alignItems="center"
                        sx={{ mb: 1 }}
                      >
                        <FieldHint
                          label={t('nodes.overridesBinding')}
                          description={t('terms.override')}
                        />
                        <Button
                          size="small"
                          variant="outlined"
                          startIcon={<AddIcon fontSize="small" />}
                          onClick={() => openPanel('add-override')}
                        >
                          {t('nodes.addOverrideBtn')}
                        </Button>
                      </Stack>
                      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
                        {configuredOverrideTargets.length === 0 ? (
                          <Typography variant="caption" color="text.secondary">
                            {t('nodes.noneOverride')}
                          </Typography>
                        ) : (
                          configuredOverrideTargets.map((targetId) => {
                            const b = extractOverrideBinding(draft.overrides?.[targetId]);
                            const namedCount = b.overrideIds.length + b.pipelineIds.length;
                            const rawAnon = draft.anonymousOverrides?.[targetId];
                            const anonCount = Array.isArray(rawAnon)
                              ? rawAnon.length
                              : rawAnon
                                ? 1
                                : 0;
                            const parts = [];
                            if (namedCount > 0) parts.push(`${t('nodes.namedShort')}:${namedCount}`);
                            if (anonCount > 0) parts.push(`${t('nodes.anonShort')}:${anonCount}`);
                            return (
                              <Chip
                                key={targetId}
                                size="small"
                                clickable
                                color="primary"
                                variant="outlined"
                                label={`${targetId} (${parts.join(', ')})`}
                                onClick={() => openOverridePanelForTarget(targetId)}
                                onDelete={() => {
                                  closePanel(`override:${targetId}`);
                                  setDraft((prev) => {
                                    const nextOv = { ...(prev.overrides || {}) };
                                    const nextAnon = { ...(prev.anonymousOverrides || {}) };
                                    delete nextOv[targetId];
                                    delete nextAnon[targetId];
                                    return {
                                      ...prev,
                                      overrides: nextOv,
                                      anonymousOverrides: nextAnon,
                                    };
                                  });
                                }}
                              />
                            );
                          })
                        )}
                      </Box>
                    </Box>

                    {isBackend && (
                      <Box>
                        <Divider sx={{ mb: 1.5 }} />
                        <ScriptBindingPicker
                          kind="node"
                          value={draft.scriptBinding}
                          onChange={(nextBinding) =>
                            setDraft((p) => ({ ...p, scriptBinding: nextBinding }))
                          }
                          scripts={allNodeScripts}
                          pipelines={allNodePipelines}
                          onScriptCreated={onScriptCreated}
                          previewContext={{
                            node: { ...draft, name: draft.name?.trim() || 'Preview-Node' },
                            groups: allGroups,
                            overrides: allOverrides,
                            overridePipelines: allOverridePipelines,
                          }}
                        />
                      </Box>
                    )}

                    <TextField
                      label={t('nodes.notes')}
                      size="small"
                      fullWidth
                      slotProps={NO_PM_SLOT_PROPS}
                      value={draft.notes}
                      onChange={(e) => setDraft((p) => ({ ...p, notes: e.target.value }))}
                    />
                  </Stack>
                </Box>

                <Box
                  sx={{
                    display: 'flex',
                    justifyContent: 'flex-end',
                    px: 2.5,
                    py: 1.4,
                    borderTop: '1px solid',
                    borderColor: 'divider',
                  }}
                >
                  <Button variant="contained" startIcon={<SaveIcon />} onClick={handleSubmit}>
                    {t('common.save')}
                  </Button>
                </Box>
              </>
            )}
          </Paper>
        </Box>
      </Modal>

      <BubblePickerDialog
        open={memberPickerOpen}
        onClose={() => setMemberPickerOpen(false)}
        title={t('nodes.members')}
        items={memberBubbleItems}
        selectedIds={selectedMemberKeys}
        onChange={(nextKeys) => updateConfig('members', nextKeys.map(parseMemberKey))}
      />

      <OverrideFormDialog
        open={createOvOpen}
        onClose={() => setCreateOvOpen(false)}
        defaultTarget={createOvTarget}
        allOverrides={allOverrides}
        onSaved={async (created) => {
          if (onOverrideCreated) await onOverrideCreated(created);
          if (created?.id) {
            const curr = extractOverrideBinding(draft.overrides?.[created.target]);
            if (!curr.overrideIds.includes(created.id)) {
              updateTargetBinding(created.target, {
                overrideIds: [...curr.overrideIds, created.id],
              });
            }
          }
        }}
      />

      {(() => {
        const activeList = anonDraftLists[anonOvEditor.targetId] || [];
        const activeEntry = activeList[anonOvEditor.index] || { format: 'js', text: OVERRIDE_TEMPLATES.js };
        const platformLabel =
          TARGET_PLATFORMS.find((p) => p.id === anonOvEditor.targetId)?.label || anonOvEditor.targetId;
        return (
          <CodeWorkspaceDialog
            open={anonOvEditor.open}
            onClose={() => setAnonOvEditor((p) => ({ ...p, open: false }))}
            mode="override"
            allowFormatChange
            language={activeEntry.format === 'js' ? 'javascript' : activeEntry.format}
            value={activeEntry.text}
            defaultTemplate={OVERRIDE_TEMPLATES[activeEntry.format] || OVERRIDE_TEMPLATES.js}
            title={`${t('nodes.overridePanelTitle', { platform: platformLabel })} · ${t('nodes.anonOverrideItem', { index: anonOvEditor.index + 1 })}`}
            previewContext={{
              node: { ...draft, name: draft.name?.trim() || 'Preview-Node' },
              targetPlatform: anonOvEditor.targetId || 'sing-box',
              groups: allGroups,
              overrides: allOverrides,
              overridePipelines: allOverridePipelines,
            }}
            onApply={(nextText, nextFmt) => {
              const fmt = nextFmt || activeEntry.format;
              const nextList = activeList.map((item, i) =>
                i === anonOvEditor.index ? { ...item, format: fmt, text: nextText } : item,
              );
              syncAnonListToDraft(anonOvEditor.targetId, nextList);
            }}
          />
        );
      })()}
    </>
  );
}
