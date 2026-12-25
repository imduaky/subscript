import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Box,
  Button,
  Chip,
  CircularProgress,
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
import SaveIcon from '@mui/icons-material/Save';
import VisibilityIcon from '@mui/icons-material/Visibility';
import SyncIcon from '@mui/icons-material/Sync';
import PublicIcon from '@mui/icons-material/Public';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import AutoFixHighIcon from '@mui/icons-material/AutoFixHigh';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import { useTranslation } from 'react-i18next';
import { TARGET_PLATFORMS, detectSubscriptionFormat } from '@subscript/core';
import { useApp } from '../context/AppContext.jsx';
import { NO_PM_SLOT_PROPS, copyTextWithToast } from '../utils/uiHelpers.js';
import CodeEditor from './CodeEditor.jsx';
import PlainHint from './PlainHint.jsx';
import LabelEditor from './LabelEditor.jsx';
import ScriptBindingPicker from './ScriptBindingPicker.jsx';
import ProxyConfigFields from './ProxyConfigFields.jsx';
import UserAgentBuilder from './UserAgentBuilder.jsx';
import CodeWorkspaceDialog from './CodeWorkspaceDialog.jsx';
import { buildConversionPreview } from './ConversionPreviewDialog.jsx';
import '../styles/sidepanel.css';

function parseUserInfoHeader(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const map = {};
  for (const part of raw.split(';')) {
    const [k, v] = part.split('=').map((s) => s?.trim());
    if (k && v && !Number.isNaN(Number(v))) map[k.toLowerCase()] = Number(v);
  }
  if (Object.keys(map).length === 0) return null;
  const formatBytes = (b) => {
    if (!b || b <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.min(units.length - 1, Math.floor(Math.log(b) / Math.log(1024)));
    return `${(b / 1024 ** i).toFixed(i >= 2 ? 2 : 0)} ${units[i]}`;
  };
  const used = (map.upload || 0) + (map.download || 0);
  const total = map.total || 0;
  const expireStr = map.expire ? new Date(map.expire * 1000).toLocaleDateString() : '';
  return {
    usedText: formatBytes(used),
    totalText: total ? formatBytes(total) : '',
    expireStr,
  };
}

function buildInitialSource(initial) {
  if (!initial) {
    return {
      id: '',
      name: '',
      mode: 'auto',
      url: '',
      proxyUrl: '',
      userAgent: '',
      format: '',
      autoIntervalSec: 3600,
      rawContent: '',
      fetchResponse: null,
      scriptBinding: { mode: 'none', scriptId: '', pipelineId: '', anonymousCode: '' },
      cacheEnabled: true,
      cacheTtl: 300,
      labels: {},
    };
  }
  return {
    id: initial.id || '',
    name: initial.name || '',
    mode: initial.mode || 'auto',
    url: initial.url || '',
    proxyUrl: initial.proxyUrl || '',
    userAgent: initial.userAgent || '',
    format: initial.format || '',
    autoIntervalSec: Number(initial.autoIntervalSec || 3600),
    rawContent: initial.rawContent || '',
    fetchResponse: initial.fetchResponse ?? null,
    scriptBinding: initial.scriptBinding || { mode: 'none', scriptId: '', pipelineId: '', anonymousCode: '' },
    cacheEnabled: initial.cacheEnabled !== false,
    cacheTtl: Number(initial.cacheTtl || 300),
    labels: initial.labels || {},
  };
}

/**
 * Subscription Source Create / Edit Dialog:
 * - Structured HTTP/SOCKS proxy fields & structured Client User-Agent builder.
 * - Three modes: Auto Pull, Manual Fetch (direct browser fetch + backend/proxy fallback), Manual Input.
 * - Subscription content & anonymous scripts both open in the spacious Mini-IDE `CodeWorkspaceDialog`.
 * - Desktop floating side-panel Live Preview matching `NodeFormDialog`.
 */
export default function SourceFormDialog({
  open,
  onClose,
  onSaved,
  initialSource = null,
  allSources = [],
  allSubscribeScripts = [],
  allSubscribePipelines = [],
  onScriptCreated,
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const { request, notify } = useApp();

  const [draft, setDraft] = useState(() => buildInitialSource(initialSource));
  const [intervalUnit, setIntervalUnit] = useState('hours');
  const [errorMsg, setErrorMsg] = useState('');
  const [saving, setSaving] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [browserFetching, setBrowserFetching] = useState(false);
  const [formatWarning, setFormatWarning] = useState(false);
  const [contentEditorOpen, setContentEditorOpen] = useState(false);

  // Side-panel Live Preview state (same interaction model as NodeFormDialog)
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewTarget, setPreviewTarget] = useState('internal');
  const [previewUa, setPreviewUa] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewNodes, setPreviewNodes] = useState([]);
  const [previewWarnings, setPreviewWarnings] = useState([]);
  const [previewLogs, setPreviewLogs] = useState([]);
  const [previewError, setPreviewError] = useState('');
  const [previewDuration, setPreviewDuration] = useState(null);

  const fileInputRef = useRef(null);
  const previewSeqRef = useRef(0);

  useEffect(() => {
    if (open) {
      const next = buildInitialSource(initialSource);
      setDraft(next);
      setIntervalUnit(next.autoIntervalSec % 3600 === 0 ? 'hours' : 'minutes');
      setErrorMsg('');
      setFormatWarning(Boolean(next.rawContent.trim() && !next.format));
      setPreviewOpen(false);
      setContentEditorOpen(false);
      setPreviewNodes([]);
      setPreviewWarnings([]);
      setPreviewLogs([]);
      setPreviewError('');
      setPreviewDuration(null);
    }
  }, [open, initialSource]);

  const runLivePreview = useCallback(async () => {
    if (!previewOpen) return;
    if (!draft.rawContent.trim()) {
      setPreviewNodes([]);
      setPreviewWarnings([]);
      setPreviewLogs([]);
      setPreviewError('');
      return;
    }
    const seq = ++previewSeqRef.current;
    setPreviewLoading(true);
    setPreviewError('');
    try {
      const res = await request('/api/sources/preview', {
        method: 'POST',
        body: {
          sourceId: draft.id || '',
          name: draft.name || 'Preview',
          mode: draft.mode,
          format: draft.format,
          rawContent: draft.rawContent,
          fetchResponse: draft.fetchResponse,
          scriptBinding: draft.scriptBinding,
          labels: draft.labels,
          userAgent: previewUa,
          bypassCache: true,
        },
      });
      if (seq !== previewSeqRef.current) return;
      setPreviewNodes(res.nodes || []);
      setPreviewWarnings(res.warnings || []);
      setPreviewLogs(res.logs || []);
      setPreviewDuration(res.durationMs ?? null);
    } catch (err) {
      if (seq !== previewSeqRef.current) return;
      setPreviewError(err.message);
      setPreviewNodes([]);
    } finally {
      if (seq === previewSeqRef.current) setPreviewLoading(false);
    }
  }, [previewOpen, draft, previewUa, request]);

  useEffect(() => {
    if (!previewOpen) return undefined;
    const timer = setTimeout(() => {
      runLivePreview();
    }, 350);
    return () => clearTimeout(timer);
  }, [previewOpen, runLivePreview]);

  const livePreviewOutput = useMemo(() => {
    if (!previewOpen) return { text: '', lang: 'json', error: '' };
    return buildConversionPreview({
      nodes: previewNodes,
      target: previewTarget,
      enableOverride: false,
    });
  }, [previewOpen, previewNodes, previewTarget]);

  const handleBackendFetch = async () => {
    if (!draft.url.trim()) {
      setErrorMsg(t('sources.urlRequired'));
      return;
    }
    setErrorMsg('');
    setFetching(true);
    try {
      const res = await request('/api/sources/fetch-draft', {
        method: 'POST',
        body: {
          url: draft.url,
          proxyUrl: draft.proxyUrl,
          userAgent: draft.userAgent,
        },
      });
      setDraft((prev) => ({
        ...prev,
        rawContent: res.rawContent || '',
        fetchResponse: res.fetchResponse ?? null,
        format: prev.format || res.detectedFormat || '',
      }));
      const finalFmt = draft.format || res.detectedFormat || '';
      setFormatWarning(!finalFmt);
      notify(t('sources.fetchSuccess'), 'success');
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setFetching(false);
    }
  };

  /**
   * Direct browser-side fetch for `manual_fetch` mode so requests originate from the user's browser IP
   * and automatically populate the subscription content & response headers.
   */
  const handleBrowserFetch = async () => {
    const targetUrl = draft.url.trim();
    if (!targetUrl) {
      setErrorMsg(t('sources.urlRequired'));
      return;
    }
    setErrorMsg('');
    setBrowserFetching(true);
    try {
      const res = await fetch(targetUrl, {
        method: 'GET',
        mode: 'cors',
        credentials: 'omit',
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ''}`);
      }
      const text = await res.text();
      const headersObj = {};
      res.headers.forEach((v, k) => {
        headersObj[String(k).toLowerCase()] = String(v);
      });
      const detected = detectSubscriptionFormat(text);
      const nextFetchResp = {
        status: res.status,
        statusText: res.statusText || '',
        ok: true,
        url: res.url || targetUrl,
        headers: headersObj,
        fetchedAt: Date.now(),
      };
      setDraft((prev) => ({
        ...prev,
        rawContent: text,
        fetchResponse: nextFetchResp,
        format: prev.format || detected || '',
      }));
      const finalFmt = draft.format || detected || '';
      setFormatWarning(!finalFmt);
      notify(t('sources.fetchSuccess'), 'success');
    } catch (err) {
      setErrorMsg(t('sources.browserFetchFailed', { reason: err?.message || 'CORS / Network Error' }));
    } finally {
      setBrowserFetching(false);
    }
  };

  const handleContentEdited = (nextContent) => {
    setDraft((prev) => {
      let nextFmt = prev.format;
      if (!nextFmt && nextContent.trim()) {
        nextFmt = detectSubscriptionFormat(nextContent);
      }
      setFormatWarning(Boolean(nextContent.trim() && !nextFmt));
      return {
        ...prev,
        rawContent: nextContent,
        format: nextFmt,
        fetchResponse: null,
      };
    });
  };

  const handleRedetectFormat = () => {
    const detected = detectSubscriptionFormat(draft.rawContent || '');
    if (detected) {
      setDraft((prev) => ({ ...prev, format: detected }));
      setFormatWarning(false);
      notify(t('sources.formatDetected', { format: detected }), 'success');
    } else {
      setFormatWarning(true);
      notify(t('sources.formatUndetected'), 'warning');
    }
  };

  const handleFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      handleContentEdited(String(reader.result || ''));
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleSave = async () => {
    setErrorMsg('');
    if (!draft.name.trim()) {
      setErrorMsg(t('sources.nameRequired'));
      return;
    }
    if (draft.mode === 'auto' && !draft.url.trim()) {
      setErrorMsg(t('sources.urlRequired'));
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: draft.name,
        mode: draft.mode,
        url: draft.url,
        proxyUrl: draft.proxyUrl,
        userAgent: draft.userAgent,
        format: draft.format,
        autoIntervalSec: Math.max(60, Number(draft.autoIntervalSec || 3600)),
        rawContent: draft.rawContent,
        fetchResponse: draft.fetchResponse,
        scriptBinding: draft.scriptBinding,
        cacheEnabled: draft.cacheEnabled,
        cacheTtl: Math.max(10, Number(draft.cacheTtl || 300)),
        labels: draft.labels,
      };
      if (initialSource?.id) {
        await request(`/api/sources/${initialSource.id}`, { method: 'PUT', body: payload });
      } else {
        await request('/api/sources', { method: 'POST', body: payload });
      }
      notify(t('common.saved'), 'success');
      if (onSaved) await onSaved();
      onClose();
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setSaving(false);
    }
  };

  const userInfo = useMemo(
    () => parseUserInfoHeader(draft.fetchResponse?.headers?.['subscription-userinfo']),
    [draft.fetchResponse],
  );

  const previewContext = useMemo(
    () => ({
      sourceId: draft.id,
      name: draft.name || 'Preview',
      mode: draft.mode,
      format: draft.format,
      rawContent: draft.rawContent,
      fetchResponse: draft.fetchResponse,
      scriptBinding: draft.scriptBinding,
      labels: draft.labels,
    }),
    [draft],
  );

  const intervalDisplayValue =
    intervalUnit === 'hours'
      ? Math.max(1, Math.round(draft.autoIntervalSec / 3600))
      : Math.max(1, Math.round(draft.autoIntervalSec / 60));

  const renderPreviewPanelBody = () => (
    <Stack spacing={1.5}>
      <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between" flexWrap="wrap">
        <FormControl size="small" sx={{ minWidth: 145 }}>
          <InputLabel>{t('overrides.target')}</InputLabel>
          <Select
            label={t('overrides.target')}
            value={previewTarget}
            onChange={(e) => setPreviewTarget(e.target.value)}
          >
            <MenuItem value="internal">{t('nodes.previewInternal')}</MenuItem>
            {TARGET_PLATFORMS.map((p) => (
              <MenuItem key={p.id} value={p.id}>
                {p.label}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <Stack direction="row" spacing={0.75} alignItems="center">
          <Chip
            size="small"
            color={previewError ? 'error' : 'primary'}
            variant="outlined"
            label={t('sources.nodeCount', { count: previewNodes.length })}
          />
          {previewDuration !== null && (
            <Typography variant="caption" color="text.secondary">
              {previewDuration}ms
            </Typography>
          )}
          <IconButton size="small" onClick={runLivePreview} disabled={previewLoading}>
            {previewLoading ? <CircularProgress size={16} /> : <SyncIcon fontSize="small" />}
          </IconButton>
        </Stack>
      </Stack>

      <UserAgentBuilder value={previewUa} onChange={setPreviewUa} title={t('sources.previewUa')} compact />

      {!draft.rawContent.trim() && <PlainHint>{t('sources.previewEmptyContent')}</PlainHint>}
      {previewError && <PlainHint severity="error">{previewError}</PlainHint>}
      {livePreviewOutput.error && <PlainHint severity="error">{livePreviewOutput.error}</PlainHint>}
      {previewWarnings.length > 0 && (
        <PlainHint severity="warning">{previewWarnings.slice(0, 3).join(' | ')}</PlainHint>
      )}

      <CodeEditor
        value={livePreviewOutput.text || ''}
        language={livePreviewOutput.lang || 'json'}
        minHeight="200px"
        maxHeight="38vh"
        readOnly
      />

      {previewLogs.length > 0 && (
        <Box
          sx={{
            p: 1,
            border: '1px solid',
            borderColor: 'divider',
            borderRadius: 1,
            maxHeight: 96,
            overflowY: 'auto',
            fontFamily: 'monospace',
            fontSize: 11,
          }}
        >
          {previewLogs.map((log, i) => (
            <Box key={i} sx={{ color: log.level === 'error' ? 'error.main' : 'text.secondary' }}>
              [{log.level}] {log.message}
            </Box>
          ))}
        </Box>
      )}

      <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
        <Button
          size="small"
          variant="outlined"
          startIcon={<ContentCopyIcon fontSize="small" />}
          disabled={!livePreviewOutput.text}
          onClick={() => copyTextWithToast(livePreviewOutput.text || '', notify, t('common.copied'))}
        >
          {t('common.copy')}
        </Button>
      </Box>
    </Stack>
  );

  const contentLang =
    draft.format === 'sing-box' || draft.format === 'internal'
      ? 'json'
      : draft.format === 'mihomo'
        ? 'yaml'
        : 'text';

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
          {/* Desktop floating side panel stack (never mounted on mobile) */}
          {!isMobile && (
            <Box className={`subscript-side-stack ${previewOpen ? 'has-panels' : ''}`}>
              {previewOpen && (
                <Paper elevation={10} className="subscript-side-window">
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
                      {t('nodes.livePreviewTitle')}
                    </Typography>
                    <IconButton size="small" onClick={() => setPreviewOpen(false)}>
                      <CloseIcon fontSize="small" />
                    </IconButton>
                  </Box>
                  <Box sx={{ p: 2, overflowY: 'auto', maxHeight: '72vh' }}>
                    {renderPreviewPanelBody()}
                  </Box>
                </Paper>
              )}
            </Box>
          )}

          {/* Main Dialog Card */}
          <Paper elevation={12} className="subscript-main-dialog-card">
            {isMobile && previewOpen ? (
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
                  <IconButton size="small" onClick={() => setPreviewOpen(false)}>
                    <ArrowBackIcon fontSize="small" />
                  </IconButton>
                  <Typography variant="subtitle1" fontWeight={600}>
                    {t('nodes.livePreviewTitle')}
                  </Typography>
                </Box>
                <Box sx={{ p: 2, overflowY: 'auto', flex: 1 }}>{renderPreviewPanelBody()}</Box>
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
                    <Typography variant="h6">
                      {initialSource ? t('sources.editSource') : t('sources.createSource')}
                    </Typography>
                    <Button
                      size="small"
                      variant={previewOpen ? 'contained' : 'outlined'}
                      startIcon={<VisibilityIcon fontSize="small" />}
                      onClick={() => setPreviewOpen((v) => !v)}
                    >
                      {t('nodes.livePreviewTitle')}
                    </Button>
                  </Stack>
                  <IconButton size="small" onClick={onClose}>
                    <CloseIcon fontSize="small" />
                  </IconButton>
                </Box>

                <Box sx={{ p: 2.5, overflowY: 'auto', flex: 1 }}>
                  <Stack spacing={2}>
                    {errorMsg && <PlainHint severity="error">{errorMsg}</PlainHint>}

                    <Grid container spacing={1.5}>
                      <Grid size={{ xs: 12, sm: 7 }}>
                        <TextField
                          label={t('common.name')}
                          size="small"
                          fullWidth
                          required
                          slotProps={NO_PM_SLOT_PROPS}
                          value={draft.name}
                          onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value }))}
                        />
                      </Grid>
                      <Grid size={{ xs: 12, sm: 5 }}>
                        <FormControl fullWidth size="small" required>
                          <InputLabel>{t('sources.mode')}</InputLabel>
                          <Select
                            label={t('sources.mode')}
                            value={draft.mode}
                            onChange={(e) => setDraft((p) => ({ ...p, mode: e.target.value }))}
                          >
                            <MenuItem value="auto">{t('sources.modeAuto')}</MenuItem>
                            <MenuItem value="manual_fetch">{t('sources.modeManualFetch')}</MenuItem>
                            <MenuItem value="manual_input">{t('sources.modeManualInput')}</MenuItem>
                          </Select>
                        </FormControl>
                      </Grid>
                    </Grid>

                    {/* Subscription URL + Fetch Actions */}
                    <Stack spacing={1.5}>
                      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
                        <TextField
                          label={t('sources.url')}
                          size="small"
                          fullWidth
                          required={draft.mode === 'auto'}
                          slotProps={NO_PM_SLOT_PROPS}
                          value={draft.url}
                          onChange={(e) => setDraft((p) => ({ ...p, url: e.target.value }))}
                        />
                        {draft.mode === 'auto' && (
                          <Button
                            size="small"
                            variant="outlined"
                            sx={{ flexShrink: 0 }}
                            startIcon={fetching ? <CircularProgress size={14} /> : <SyncIcon fontSize="small" />}
                            disabled={fetching || !draft.url.trim()}
                            onClick={handleBackendFetch}
                          >
                            {t('sources.fetchNow')}
                          </Button>
                        )}
                        {draft.mode === 'manual_fetch' && (
                          <Stack direction="row" spacing={0.75} sx={{ flexShrink: 0 }} flexWrap="wrap">
                            <Button
                              size="small"
                              variant="contained"
                              startIcon={
                                browserFetching ? <CircularProgress size={14} color="inherit" /> : <PublicIcon fontSize="small" />
                              }
                              disabled={browserFetching || !draft.url.trim()}
                              onClick={handleBrowserFetch}
                            >
                              {t('sources.browserFetch')}
                            </Button>
                            <Button
                              size="small"
                              variant="outlined"
                              startIcon={fetching ? <CircularProgress size={14} /> : <SyncIcon fontSize="small" />}
                              disabled={fetching || !draft.url.trim()}
                              onClick={handleBackendFetch}
                            >
                              {t('sources.backendFetch')}
                            </Button>
                            <Button
                              size="small"
                              variant="text"
                              startIcon={<OpenInNewIcon fontSize="small" />}
                              disabled={!draft.url.trim()}
                              onClick={() => window.open(draft.url, '_blank', 'noopener,noreferrer')}
                            >
                              {t('sources.openInBrowser')}
                            </Button>
                          </Stack>
                        )}
                      </Stack>

                      {draft.mode === 'auto' && (
                        <Grid container spacing={1.5}>
                          <Grid size={{ xs: 7, sm: 4 }}>
                            <TextField
                              label={t('sources.autoInterval')}
                              type="number"
                              size="small"
                              fullWidth
                              slotProps={{ htmlInput: { min: 1 }, ...NO_PM_SLOT_PROPS }}
                              value={intervalDisplayValue}
                              onChange={(e) => {
                                const num = Math.max(1, Number(e.target.value || 1));
                                const sec = intervalUnit === 'hours' ? num * 3600 : num * 60;
                                setDraft((p) => ({ ...p, autoIntervalSec: Math.max(60, sec) }));
                              }}
                            />
                          </Grid>
                          <Grid size={{ xs: 5, sm: 3 }}>
                            <FormControl fullWidth size="small">
                              <InputLabel>{t('sources.intervalUnit')}</InputLabel>
                              <Select
                                label={t('sources.intervalUnit')}
                                value={intervalUnit}
                                onChange={(e) => {
                                  const nextUnit = e.target.value;
                                  setIntervalUnit(nextUnit);
                                  const sec =
                                    nextUnit === 'hours'
                                      ? Math.max(1, intervalDisplayValue) * 3600
                                      : Math.max(1, intervalDisplayValue) * 60;
                                  setDraft((p) => ({ ...p, autoIntervalSec: Math.max(60, sec) }));
                                }}
                              >
                                <MenuItem value="minutes">{t('sources.unitMinutes')}</MenuItem>
                                <MenuItem value="hours">{t('sources.unitHours')}</MenuItem>
                              </Select>
                            </FormControl>
                          </Grid>
                        </Grid>
                      )}

                      {draft.mode !== 'manual_input' && (
                        <>
                          <ProxyConfigFields
                            value={draft.proxyUrl}
                            onChange={(nextProxy) => setDraft((p) => ({ ...p, proxyUrl: nextProxy }))}
                          />
                          <UserAgentBuilder
                            value={draft.userAgent}
                            onChange={(nextUa) => setDraft((p) => ({ ...p, userAgent: nextUa }))}
                          />
                        </>
                      )}

                      {draft.mode === 'manual_fetch' && (
                        <PlainHint>{t('sources.manualFetchHint')}</PlainHint>
                      )}
                    </Stack>

                    <Divider />

                    {/* Format Detection & Pinning + Content Editor Trigger Row */}
                    <Stack spacing={1.25}>
                      <Grid container spacing={1.5} alignItems="center">
                        <Grid size={{ xs: 12, sm: 7 }}>
                          <FormControl fullWidth size="small">
                            <InputLabel>{t('sources.format')}</InputLabel>
                            <Select
                              label={t('sources.format')}
                              value={draft.format}
                              onChange={(e) => {
                                setDraft((p) => ({ ...p, format: e.target.value }));
                                if (e.target.value) setFormatWarning(false);
                              }}
                            >
                              <MenuItem value="">{t('sources.formatAuto')}</MenuItem>
                              <MenuItem value="mihomo">Mihomo (YAML)</MenuItem>
                              <MenuItem value="sing-box">Sing-box (JSON)</MenuItem>
                              <MenuItem value="uri">{t('sources.formatUri')}</MenuItem>
                              <MenuItem value="internal">{t('nodes.previewInternal')} (JSON)</MenuItem>
                            </Select>
                          </FormControl>
                        </Grid>
                        <Grid size={{ xs: 12, sm: 5 }}>
                          <Button
                            size="small"
                            variant="outlined"
                            startIcon={<AutoFixHighIcon fontSize="small" />}
                            disabled={!draft.rawContent.trim()}
                            onClick={handleRedetectFormat}
                          >
                            {t('sources.redetectFormat')}
                          </Button>
                        </Grid>
                      </Grid>
                      {formatWarning && (
                        <PlainHint severity="warning">{t('sources.formatUndetected')}</PlainHint>
                      )}

                      {/* Compact single-row subscription content bar opening Mini-IDE workspace */}
                      <Stack
                        direction="row"
                        justifyContent="space-between"
                        alignItems="center"
                        flexWrap="wrap"
                        gap={1}
                      >
                        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                          <Typography variant="subtitle2" fontWeight={600}>
                            {t('sources.rawContent')}
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            {t('sources.contentChars', { count: draft.rawContent.length })}
                          </Typography>
                          {draft.fetchResponse && (
                            <Chip
                              size="small"
                              color="success"
                              variant="outlined"
                              label={`HTTP ${draft.fetchResponse.status}`}
                              sx={{ height: 20, fontSize: 11 }}
                            />
                          )}
                          {userInfo && (
                            <Chip
                              size="small"
                              variant="outlined"
                              label={
                                userInfo.totalText
                                  ? `${userInfo.usedText} / ${userInfo.totalText}${userInfo.expireStr ? ` · ${userInfo.expireStr}` : ''}`
                                  : userInfo.usedText
                              }
                              sx={{ height: 20, fontSize: 11 }}
                            />
                          )}
                        </Stack>
                        <Stack direction="row" spacing={0.75} alignItems="center">
                          <Button
                            size="small"
                            variant="outlined"
                            startIcon={<UploadFileIcon fontSize="small" />}
                            onClick={() => fileInputRef.current?.click()}
                          >
                            {t('sources.uploadFile')}
                          </Button>
                          <input ref={fileInputRef} type="file" hidden onChange={handleFileUpload} />
                          <Button
                            size="small"
                            variant="outlined"
                            startIcon={<OpenInNewIcon fontSize="small" />}
                            onClick={() => setContentEditorOpen(true)}
                          >
                            {t('scripts.openEditor')}
                          </Button>
                        </Stack>
                      </Stack>
                    </Stack>

                    <Divider />

                    {/* Subscribe Script Binding + Cache Control */}
                    <ScriptBindingPicker
                      kind="subscribe"
                      value={draft.scriptBinding}
                      onChange={(next) => setDraft((p) => ({ ...p, scriptBinding: next }))}
                      scripts={allSubscribeScripts}
                      pipelines={allSubscribePipelines}
                      onScriptCreated={onScriptCreated}
                      previewContext={previewContext}
                    />

                    <Grid container spacing={1.5} alignItems="center">
                      <Grid size={{ xs: 12, sm: 6 }}>
                        <FormControlLabel
                          control={
                            <Switch
                              size="small"
                              checked={draft.cacheEnabled}
                              onChange={(e) => setDraft((p) => ({ ...p, cacheEnabled: e.target.checked }))}
                            />
                          }
                          label={<Typography variant="body2">{t('common.enableCache')}</Typography>}
                        />
                      </Grid>
                      {draft.cacheEnabled && (
                        <Grid size={{ xs: 12, sm: 6 }}>
                          <TextField
                            label={t('common.cacheTtl')}
                            type="number"
                            size="small"
                            fullWidth
                            slotProps={{ htmlInput: { min: 10 }, ...NO_PM_SLOT_PROPS }}
                            value={draft.cacheTtl}
                            onChange={(e) =>
                              setDraft((p) => ({ ...p, cacheTtl: Math.max(10, Number(e.target.value || 10)) }))
                            }
                          />
                        </Grid>
                      )}
                    </Grid>

                    <Divider />
                    <LabelEditor
                      labels={draft.labels}
                      onChange={(nextLabels) => setDraft((p) => ({ ...p, labels: nextLabels }))}
                      allItems={allSources}
                    />
                  </Stack>
                </Box>

                <Box
                  sx={{
                    px: 2.5,
                    py: 1.25,
                    borderTop: '1px solid',
                    borderColor: 'divider',
                    display: 'flex',
                    justifyContent: 'flex-end',
                    gap: 1,
                  }}
                >
                  <Button
                    variant="contained"
                    startIcon={<SaveIcon />}
                    disabled={saving || !draft.name.trim() || (draft.mode === 'auto' && !draft.url.trim())}
                    onClick={handleSave}
                  >
                    {t('common.save')}
                  </Button>
                </Box>
              </>
            )}
          </Paper>
        </Box>
      </Modal>

      {/* Spacious Full-Workspace Editor for Subscription Content with Live Node Preview */}
      <CodeWorkspaceDialog
        open={contentEditorOpen}
        onClose={() => setContentEditorOpen(false)}
        mode="content"
        language={contentLang}
        value={draft.rawContent}
        title={`${t('sources.rawContent')}${draft.name ? ` · ${draft.name}` : ''}`}
        previewContext={previewContext}
        onFormatChange={(detectedFmt) => {
          setDraft((p) => ({ ...p, format: detectedFmt }));
          if (detectedFmt) setFormatWarning(false);
        }}
        onApply={(nextContent) => handleContentEdited(nextContent)}
      />
    </>
  );
}
