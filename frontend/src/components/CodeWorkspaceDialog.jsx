import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Box,
  Button,
  Chip,
  CircularProgress,
  DialogActions,
  DialogContent,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  Tab,
  Tabs,
  Typography,
  useMediaQuery,
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import CheckIcon from '@mui/icons-material/Check';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import AutoFixHighIcon from '@mui/icons-material/AutoFixHigh';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline';
import yaml from 'js-yaml';
import { useTranslation } from 'react-i18next';
import { TARGET_PLATFORMS, detectSubscriptionFormat, getTargetPlatform } from '@subscript/core';
import { useApp } from '../context/AppContext.jsx';
import { copyTextWithToast, formatSubscriptionFormatLabel } from '../utils/uiHelpers.js';
import AppDialog from './AppDialog.jsx';
import DialogHeader from './DialogHeader.jsx';
import CodeEditor from './CodeEditor.jsx';
import PlainHint from './PlainHint.jsx';
import UserAgentBuilder from './UserAgentBuilder.jsx';
import { buildConversionPreview } from './ConversionPreviewDialog.jsx';

const LANG_BADGE_LABELS = {
  javascript: 'JS',
  json: 'JSON',
  yaml: 'YAML',
  text: 'TEXT',
};

function checkQuickSyntax(text, language) {
  const trimmed = String(text || '').trim();
  if (!trimmed || language === 'text') return { show: false, ok: true, error: '' };
  if (language === 'json') {
    try {
      JSON.parse(trimmed);
      return { show: true, ok: true, error: '' };
    } catch (err) {
      return { show: true, ok: false, error: err.message };
    }
  }
  if (language === 'yaml') {
    try {
      yaml.load(trimmed);
      return { show: true, ok: true, error: '' };
    } catch (err) {
      return { show: true, ok: false, error: err.message };
    }
  }
  if (language === 'javascript') {
    try {
      const normalized = trimmed
        .replace(/^\s*export\s+default\s+async\s+function\b/gm, 'async function __sub_default__')
        .replace(/^\s*export\s+default\s+function\b/gm, 'function __sub_default__')
        .replace(/^\s*export\s+default\s+/gm, 'const __sub_default__ = ')
        .replace(/^\s*export\s+(async\s+function|function|const|let|var|class)\b/gm, '$1');
      // eslint-disable-next-line no-new-func
      new Function(normalized);
      return { show: true, ok: true, error: '' };
    } catch (err) {
      return { show: true, ok: false, error: err.message };
    }
  }
  return { show: false, ok: true, error: '' };
}

/**
 * Universal Full-Workspace Mini-IDE Dialog (`92vw × 88vh` desktop split-pane, fullscreen tabbed mobile).
 *
 * Supported modes:
 * - `mode="script"`: JS authoring with SubScript autocomplete & hover docs (`kind`: `subscribe` | `node_group` | `node` | `request`)
 *   and right-side live preview (when `previewContext` is supplied).
 * - `mode="override"`: JS / JSON / YAML platform override authoring with live node conversion preview.
 * - `mode="content"`: Upstream subscription raw content authoring (file load, format detect) with live parsed-node preview.
 */
export default function CodeWorkspaceDialog({
  open,
  onClose,
  mode = 'script',
  kind = 'subscribe',
  language = 'javascript',
  allowFormatChange = false,
  value = '',
  defaultTemplate = '',
  onApply,
  onFormatChange,
  title = '',
  previewContext = null,
  readOnly = false,
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const { mode: appMode, request, notify } = useApp();

  const [draft, setDraft] = useState(value || '');
  const [activeFormat, setActiveFormat] = useState(language === 'javascript' ? 'js' : language);
  const [mobileTab, setMobileTab] = useState(0);
  const [previewTarget, setPreviewTarget] = useState('internal');
  const [simUa, setSimUa] = useState('');
  const [loading, setLoading] = useState(false);
  const [previewNodes, setPreviewNodes] = useState([]);
  const [overridePreviewText, setOverridePreviewText] = useState('');
  const [overridePreviewLang, setOverridePreviewLang] = useState('json');
  const [previewWarnings, setPreviewWarnings] = useState([]);
  const [previewLogs, setPreviewLogs] = useState([]);
  const [previewError, setPreviewError] = useState('');
  const [durationMs, setDurationMs] = useState(null);
  const [excludedNode, setExcludedNode] = useState(false);

  const reqSeqRef = useRef(0);
  const fileInputRef = useRef(null);
  const wasOpenRef = useRef(false);

  const resolveDefaultTemplate = useCallback(
    (fmt) => {
      if (!defaultTemplate) return '';
      if (typeof defaultTemplate === 'object') {
        return defaultTemplate[fmt] || defaultTemplate.js || '';
      }
      return String(defaultTemplate);
    },
    [defaultTemplate],
  );

  // Only initialize draft & reset transient preview state when dialog opens (false -> true)
  // so changing format/language inside the workspace never wipes unsaved user edits.
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      const initialFmt = language === 'javascript' ? 'js' : language;
      const initial = value && value.trim() ? value : resolveDefaultTemplate(initialFmt);
      setDraft(initial);
      setActiveFormat(initialFmt);
      setMobileTab(0);
      setSimUa('');
      setPreviewNodes([]);
      setPreviewError('');
      setPreviewWarnings([]);
      setPreviewLogs([]);
      setDurationMs(null);
      setExcludedNode(false);
      setOverridePreviewText('');
      if (mode === 'override' && previewContext?.targetPlatform) {
        setPreviewTarget(previewContext.targetPlatform);
      } else {
        setPreviewTarget('internal');
      }
    }
    wasOpenRef.current = open;
  }, [open, value, language, mode, previewContext?.targetPlatform, resolveDefaultTemplate]);

  const effectiveLang = useMemo(() => {
    if (mode === 'override') {
      return activeFormat === 'js' ? 'javascript' : activeFormat;
    }
    return language;
  }, [mode, activeFormat, language]);

  const effectiveIdeKind = useMemo(() => {
    if (effectiveLang !== 'javascript') return '';
    if (mode === 'override') return 'override';
    if (mode === 'script') return kind;
    return '';
  }, [effectiveLang, mode, kind]);

  const syntaxStatus = useMemo(() => checkQuickSyntax(draft, effectiveLang), [draft, effectiveLang]);

  const hasPreviewPane = useMemo(() => {
    if (!previewContext) return false;
    if (mode === 'content') return appMode === 'backend';
    if (mode === 'override') {
      if (!previewContext.node) return false;
      // JS override live execution requires the backend sandbox; JSON/YAML works offline too
      return activeFormat !== 'js' || appMode === 'backend';
    }
    if (mode === 'script') {
      return appMode === 'backend' && (kind === 'subscribe' || kind === 'node' || kind === 'node_group');
    }
    return false;
  }, [previewContext, mode, kind, appMode, activeFormat]);

  const canRunPreview = useMemo(() => {
    if (!hasPreviewPane || !previewContext) return false;
    if (mode === 'content') return Boolean(String(draft || '').trim());
    if (mode === 'override') return Boolean(previewContext.node);
    if (kind === 'subscribe') return Boolean(String(previewContext.rawContent || '').trim());
    if (kind === 'node') return Boolean(previewContext.node);
    if (kind === 'node_group') return Array.isArray(previewContext.nodes);
    return false;
  }, [hasPreviewPane, previewContext, mode, kind, draft]);

  // Only `node` scripts depend on targetPlatform on the backend; other modes convert cached nodes client-side
  const nodeScriptPlatform =
    mode === 'script' && kind === 'node'
      ? previewTarget === 'internal'
        ? 'sing-box'
        : previewTarget
      : '';

  const runPreview = useCallback(
    async (textToRun, fmtForRun) => {
      if (!open || !canRunPreview) return;
      const seq = ++reqSeqRef.current;
      setLoading(true);
      setPreviewError('');
      try {
        if (mode === 'content' || (mode === 'script' && kind === 'subscribe')) {
          const isContentMode = mode === 'content';
          const effectiveRaw = isContentMode ? textToRun : previewContext.rawContent || '';
          const effectiveFormat = isContentMode
            ? previewContext.format || detectSubscriptionFormat(effectiveRaw)
            : previewContext.format || '';
          const res = await request('/api/sources/preview', {
            method: 'POST',
            body: {
              sourceId: previewContext.sourceId || '',
              name: previewContext.name || 'Preview',
              mode: previewContext.mode || 'manual_input',
              format: effectiveFormat,
              rawContent: effectiveRaw,
              fetchResponse: previewContext.fetchResponse ?? null,
              scriptBinding: isContentMode
                ? previewContext.scriptBinding || { mode: 'none' }
                : { mode: 'anonymous', anonymousCode: textToRun },
              labels: previewContext.labels || {},
              userAgent: simUa,
              bypassCache: true,
            },
          });
          if (seq !== reqSeqRef.current) return;
          setPreviewNodes(res.nodes || []);
          setPreviewWarnings(res.warnings || []);
          setPreviewLogs(res.logs || []);
          setDurationMs(res.durationMs ?? null);
          setExcludedNode(false);
        } else if (mode === 'override') {
          const targetId = previewContext.targetPlatform || 'sing-box';
          const outLang = getTargetPlatform(targetId)?.defaultFormat || 'json';
          setOverridePreviewLang(outLang);

          if (fmtForRun === 'js') {
            if (appMode !== 'backend') return;
            const res = await request('/api/scripts/preview-inline', {
              method: 'POST',
              body: {
                kind: 'override',
                code: textToRun,
                node: previewContext.node,
                targetPlatform: targetId,
              },
            });
            if (seq !== reqSeqRef.current) return;
            setExcludedNode(Boolean(res.excluded));
            setPreviewLogs(res.logs || []);
            setDurationMs(res.durationMs ?? null);
            if (res.excluded) {
              setOverridePreviewText('null');
            } else {
              setOverridePreviewText(
                outLang === 'yaml'
                  ? yaml.dump(res.node || {}, { indent: 2 })
                  : JSON.stringify(res.node || {}, null, 2),
              );
            }
          } else {
            // JSON / YAML override applied directly via core converter
            const loaded = yaml.load(textToRun || '{}');
            const patchObj = loaded === undefined || loaded === null ? {} : loaded;
            if (!patchObj || typeof patchObj !== 'object' || Array.isArray(patchObj)) {
              throw new Error(t('overrides.invalidObject'));
            }
            const cloned = structuredClone(previewContext.node);
            cloned.anonymousOverrides = {
              ...(cloned.anonymousOverrides || {}),
              [targetId]: { format: fmtForRun, content: patchObj },
            };
            const built = buildConversionPreview({
              nodes: [cloned],
              target: targetId,
              enableOverride: true,
              groups: previewContext.groups || [],
              overrides: previewContext.overrides || [],
              overridePipelines: previewContext.overridePipelines || [],
            });
            if (seq !== reqSeqRef.current) return;
            if (built.error) throw new Error(built.error);
            setExcludedNode(false);
            setPreviewLogs([]);
            setDurationMs(0);
            setOverridePreviewText(built.text);
          }
        } else if (kind === 'node') {
          const res = await request('/api/scripts/preview-inline', {
            method: 'POST',
            body: {
              kind: 'node',
              code: textToRun,
              node: previewContext.node,
              targetPlatform: nodeScriptPlatform || 'sing-box',
            },
          });
          if (seq !== reqSeqRef.current) return;
          setExcludedNode(Boolean(res.excluded));
          setPreviewNodes(res.node ? [res.node] : []);
          setPreviewWarnings([]);
          setPreviewLogs(res.logs || []);
          setDurationMs(res.durationMs ?? null);
        } else if (kind === 'node_group') {
          const res = await request('/api/scripts/preview-inline', {
            method: 'POST',
            body: {
              kind: 'node_group',
              code: textToRun,
              group: previewContext.group || { id: 'preview', name: 'Preview', labels: {} },
              nodes: previewContext.nodes || [],
            },
          });
          if (seq !== reqSeqRef.current) return;
          setExcludedNode(false);
          setPreviewNodes(res.nodes || []);
          setPreviewWarnings([]);
          setPreviewLogs(res.logs || []);
          setDurationMs(res.durationMs ?? null);
        }
      } catch (err) {
        if (seq !== reqSeqRef.current) return;
        setPreviewError(err.message);
        setPreviewNodes([]);
        setOverridePreviewText('');
      } finally {
        if (seq === reqSeqRef.current) setLoading(false);
      }
    },
    [open, canRunPreview, mode, kind, previewContext, request, simUa, nodeScriptPlatform, appMode, t],
  );

  useEffect(() => {
    if (!open || !canRunPreview) return undefined;
    const timer = setTimeout(() => {
      runPreview(draft, activeFormat);
    }, 450);
    return () => clearTimeout(timer);
  }, [open, canRunPreview, draft, activeFormat, runPreview]);

  const formattedPreview = useMemo(() => {
    if (mode === 'override') {
      return { text: overridePreviewText, lang: overridePreviewLang, error: '' };
    }
    if (excludedNode) {
      return { text: 'null', lang: 'json', error: '' };
    }
    return buildConversionPreview({
      nodes: previewNodes,
      target: previewTarget,
      enableOverride: false,
      groups: previewContext?.groups || [],
      overrides: previewContext?.overrides || [],
      overridePipelines: previewContext?.overridePipelines || [],
    });
  }, [mode, overridePreviewText, overridePreviewLang, excludedNode, previewNodes, previewTarget, previewContext]);

  const lineCount = draft ? draft.split(/\r?\n/).length : 0;

  const hintText =
    mode === 'content'
      ? t('sources.contentWorkspaceHint')
      : mode === 'override'
        ? t('terms.override')
        : kind === 'subscribe'
          ? t('scripts.subscribeScriptHint')
          : kind === 'node_group'
            ? t('scripts.nodeGroupHint')
            : kind === 'request'
              ? t('terms.trustHttp')
              : t('scripts.nodeScriptHint');

  const handleFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setDraft(String(reader.result || ''));
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const renderEditorPane = () => (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, gap: 1 }}>
      <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1}>
        <Typography variant="caption" color="text.secondary" sx={{ flex: 1, minWidth: 160 }}>
          {hintText}
        </Typography>
        <Stack direction="row" spacing={0.75} alignItems="center">
          {mode === 'override' && allowFormatChange && !readOnly && (
            <FormControl size="small" sx={{ minWidth: 96 }}>
              <Select
                value={activeFormat}
                onChange={(e) => {
                  const nextFmt = e.target.value;
                  setActiveFormat(nextFmt);
                  onFormatChange?.(nextFmt);
                }}
              >
                <MenuItem value="js">JS</MenuItem>
                <MenuItem value="json">JSON</MenuItem>
                <MenuItem value="yaml">YAML</MenuItem>
              </Select>
            </FormControl>
          )}
          {mode === 'content' && !readOnly && (
            <>
              <Button
                size="small"
                variant="outlined"
                startIcon={<UploadFileIcon fontSize="small" />}
                onClick={() => fileInputRef.current?.click()}
              >
                {t('nodes.importFromFile')}
              </Button>
              <input ref={fileInputRef} type="file" hidden onChange={handleFileUpload} />
              <Button
                size="small"
                variant="outlined"
                startIcon={<AutoFixHighIcon fontSize="small" />}
                disabled={!draft.trim()}
                onClick={() => {
                  const detected = detectSubscriptionFormat(draft);
                  if (detected) {
                    onFormatChange?.(detected);
                    notify(
                      t('sources.formatDetected', {
                        format: formatSubscriptionFormatLabel(detected, t),
                      }),
                      'success',
                    );
                  } else {
                    notify(t('sources.formatUndetected'), 'warning');
                  }
                }}
              >
                {t('sources.redetectFormat')}
              </Button>
            </>
          )}
          {resolveDefaultTemplate(activeFormat) && !readOnly && mode !== 'content' && (
            <Button
              size="small"
              startIcon={<RestartAltIcon fontSize="small" />}
              onClick={() => setDraft(resolveDefaultTemplate(activeFormat))}
            >
              {t('scripts.resetTemplate')}
            </Button>
          )}
        </Stack>
      </Stack>

      <Box sx={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
        <CodeEditor
          value={draft}
          onChange={setDraft}
          language={effectiveLang}
          ideKind={effectiveIdeKind}
          minHeight={isMobile ? '52vh' : '62vh'}
          maxHeight={isMobile ? '62vh' : '68vh'}
          readOnly={readOnly}
        />
      </Box>

      {/* Mini-IDE status bar */}
      <Stack
        direction="row"
        justifyContent="space-between"
        alignItems="center"
        flexWrap="wrap"
        gap={1}
        sx={{ px: 0.5 }}
      >
        <Stack direction="row" spacing={1} alignItems="center">
          <Chip
            size="small"
            variant="outlined"
            label={LANG_BADGE_LABELS[effectiveLang] || effectiveLang.toUpperCase()}
            sx={{ height: 20, fontSize: 10.5 }}
          />
          <Typography variant="caption" color="text.secondary">
            {t('scripts.editorStats', { lines: lineCount, chars: draft.length })}
          </Typography>
          {effectiveIdeKind && !readOnly && (
            <Typography variant="caption" color="text.secondary">
              {t('scripts.ideShortcutHint')}
            </Typography>
          )}
        </Stack>
        {syntaxStatus.show && (
          <Stack direction="row" spacing={0.5} alignItems="center">
            {syntaxStatus.ok ? (
              <>
                <CheckCircleOutlineIcon sx={{ fontSize: 14, color: 'success.main' }} />
                <Typography variant="caption" color="success.main">
                  {t('scripts.syntaxOk')}
                </Typography>
              </>
            ) : (
              <>
                <ErrorOutlineIcon sx={{ fontSize: 14, color: 'error.main' }} />
                <Typography
                  variant="caption"
                  color="error.main"
                  noWrap
                  sx={{ maxWidth: 260 }}
                  title={syntaxStatus.error}
                >
                  {syntaxStatus.error}
                </Typography>
              </>
            )}
          </Stack>
        )}
      </Stack>
    </Box>
  );

  const renderPreviewPane = () => (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, gap: 1.25 }}>
      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" justifyContent="space-between">
        {mode !== 'override' ? (
          <FormControl size="small" sx={{ minWidth: 155 }}>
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
        ) : (
          <Chip
            size="small"
            color="primary"
            variant="outlined"
            label={`${getTargetPlatform(previewContext?.targetPlatform || 'sing-box')?.label || previewContext?.targetPlatform || 'Sing-box'} (${overridePreviewLang.toUpperCase()})`}
          />
        )}
        <Stack direction="row" spacing={0.75} alignItems="center">
          {!loading && canRunPreview && mode !== 'override' && (
            <Chip
              size="small"
              color={previewError ? 'error' : 'primary'}
              variant="outlined"
              label={t('groups.memberCount', { count: previewNodes.length })}
            />
          )}
          {durationMs !== null && !loading && (
            <Typography variant="caption" color="text.secondary">
              {durationMs}ms
            </Typography>
          )}
          <Button
            size="small"
            variant="outlined"
            startIcon={loading ? <CircularProgress size={14} /> : <PlayArrowIcon fontSize="small" />}
            disabled={!canRunPreview || loading}
            onClick={() => runPreview(draft, activeFormat)}
          >
            {t('scripts.runPreview')}
          </Button>
        </Stack>
      </Stack>

      {(mode === 'content' || (mode === 'script' && kind === 'subscribe')) && (
        <Box
          sx={{
            p: 1.25,
            border: '1px solid',
            borderColor: 'divider',
            borderRadius: '16px',
            bgcolor: 'var(--sub-surface-low)',
          }}
        >
          <UserAgentBuilder
            value={simUa}
            onChange={setSimUa}
            title={t('sources.previewUa')}
            compact
          />
        </Box>
      )}

      {!canRunPreview && <PlainHint>{t('scripts.previewNoInput')}</PlainHint>}
      {previewError && <PlainHint severity="error">{previewError}</PlainHint>}
      {formattedPreview.error && <PlainHint severity="error">{formattedPreview.error}</PlainHint>}
      {previewWarnings.length > 0 && (
        <PlainHint severity="warning">{previewWarnings.slice(0, 4).join(' | ')}</PlainHint>
      )}
      {excludedNode && <PlainHint severity="info">{t('scripts.nodeExcludedHint')}</PlainHint>}

      <Box sx={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
        <CodeEditor
          value={formattedPreview.text || ''}
          language={formattedPreview.lang || 'json'}
          minHeight={isMobile ? '42vh' : '44vh'}
          maxHeight={isMobile ? '52vh' : '54vh'}
          readOnly
        />
      </Box>

      {previewLogs.length > 0 && (
        <Box
          sx={{
            p: 1.25,
            border: '1px solid',
            borderColor: 'divider',
            borderRadius: '16px',
            bgcolor: 'var(--sub-surface-container)',
            maxHeight: 100,
            overflowY: 'auto',
            fontFamily: 'monospace',
            fontSize: 11.5,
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
          disabled={!formattedPreview.text}
          onClick={() => copyTextWithToast(formattedPreview.text || '', notify, t('common.copied'))}
        >
          {t('common.copy')}
        </Button>
      </Box>
    </Box>
  );

  return (
    <AppDialog
      open={open}
      onClose={onClose}
      fullScreen={isMobile}
      maxWidth={false}
      PaperProps={{
        sx: isMobile
          ? undefined
          : {
              width: hasPreviewPane ? '92vw' : '80vw',
              maxWidth: hasPreviewPane ? 1560 : 1180,
              height: '88vh',
              maxHeight: '90vh',
              display: 'flex',
              flexDirection: 'column',
            },
      }}
    >
      <DialogHeader
        title={title || t('scripts.editorWorkspaceTitle')}
        onClose={onClose}
      />

      {isMobile && hasPreviewPane && (
        <Box sx={{ px: 2, pb: 0.75 }}>
          <Tabs
            value={mobileTab}
            onChange={(_, v) => setMobileTab(v)}
            variant="fullWidth"
            sx={{
              minHeight: 38,
              p: 0.45,
              borderRadius: '9999px',
              bgcolor: 'var(--sub-surface-high)',
              '& .MuiTabs-indicator': { display: 'none' },
              '& .MuiTab-root': {
                minHeight: 32,
                py: 0.5,
                borderRadius: '9999px',
                '&.Mui-selected': {
                  bgcolor: 'var(--sub-card-bg)',
                  color: 'primary.main',
                  fontWeight: 600,
                },
              },
            }}
          >
            <Tab label={t('scripts.codeTab')} />
            <Tab label={t('nodes.livePreviewTitle')} />
          </Tabs>
        </Box>
      )}

      <DialogContent
        dividers
        sx={{
          flex: 1,
          minHeight: 0,
          p: 2,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {!hasPreviewPane ? (
          renderEditorPane()
        ) : isMobile ? (
          mobileTab === 0 ? renderEditorPane() : renderPreviewPane()
        ) : (
          <Box sx={{ display: 'flex', flex: 1, minHeight: 0, gap: 2.5 }}>
            <Box sx={{ flex: '1 1 54%', minWidth: 0, display: 'flex', flexDirection: 'column' }}>
              {renderEditorPane()}
            </Box>
            <Box sx={{ flex: '1 1 46%', minWidth: 0, display: 'flex', flexDirection: 'column' }}>
              {renderPreviewPane()}
            </Box>
          </Box>
        )}
      </DialogContent>

      {!readOnly && (
        <DialogActions>
          <Button
            variant="contained"
            startIcon={<CheckIcon />}
            onClick={() => {
              onApply?.(draft, activeFormat);
              onClose();
            }}
          >
            {t('scripts.applyCode')}
          </Button>
        </DialogActions>
      )}
    </AppDialog>
  );
}
