import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Box,
  Button,
  Chip,
  FormControlLabel,
  Grid,
  IconButton,
  Stack,
  Switch,
  Tab,
  Tabs,
  TextField,
  Typography,
} from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useApp } from '../context/AppContext.jsx';
import { resolveLocalizedText } from '../utils/uiHelpers.js';
import FieldHint from '../components/FieldHint.jsx';
import PlainHint from '../components/PlainHint.jsx';
import CodeEditor from '../components/CodeEditor.jsx';
import ClipboardActions from '../components/ClipboardActions.jsx';
import PipelineConfigForm from '../components/PipelineConfigForm.jsx';

export default function SubscriptionDebugPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { t, i18n } = useTranslation();
  const { request, notify, setToolbarContent } = useApp();

  const [link, setLink] = useState(null);
  const [scriptsMeta, setScriptsMeta] = useState([]);
  const [configValues, setConfigValues] = useState({});
  const [queryParams, setQueryParams] = useState({});
  const [headerParams, setHeaderParams] = useState({});
  const [userAgent, setUserAgent] = useState('sing-box/1.14.1');
  const [securityAudit, setSecurityAudit] = useState(true);
  const [bypassCache, setBypassCache] = useState(false);

  const [running, setRunning] = useState(false);
  const [debugOutput, setDebugOutput] = useState(null);
  const [resultTab, setResultTab] = useState(0);

  const loadLinkAndSchema = useCallback(async () => {
    try {
      const linkRes = await request(`/api/subscriptions/${id}`);
      const lnk = linkRes.link;
      setLink(lnk);
      setConfigValues(lnk.configValues || {});

      const schemaRes = await request('/api/pipelines/preview-schema', {
        method: 'POST',
        body: lnk.pipelineId ? { pipelineId: lnk.pipelineId } : {},
      });
      setScriptsMeta(schemaRes.scripts || []);
    } catch (err) {
      notify(err.message, 'error');
    }
  }, [id, request, notify]);

  useEffect(() => {
    loadLinkAndSchema();
  }, [loadLinkAndSchema]);

  const runDebug = useCallback(async () => {
    setRunning(true);
    setDebugOutput(null);
    try {
      const cleanQuery = Object.fromEntries(
        Object.entries(queryParams).filter(([, v]) => v !== '' && v !== undefined && v !== null),
      );
      const cleanHeaders = Object.fromEntries(
        Object.entries(headerParams).filter(([, v]) => v !== '' && v !== undefined && v !== null),
      );
      const res = await request(`/api/subscriptions/${id}/debug`, {
        method: 'POST',
        body: {
          configValues,
          query: cleanQuery,
          headers: cleanHeaders,
          userAgent,
          securityAudit,
          bypassCache,
        },
      });
      setDebugOutput(res);
    } catch (err) {
      setDebugOutput({ error: err.message });
    } finally {
      setRunning(false);
    }
  }, [id, request, configValues, queryParams, headerParams, userAgent, securityAudit, bypassCache]);

  useEffect(() => {
    setToolbarContent(
      <Stack direction="row" spacing={1} alignItems="center" sx={{ width: '100%' }}>
        <IconButton size="small" onClick={() => navigate('/subscriptions')}>
          <ArrowBackIcon fontSize="small" />
        </IconButton>
        <Typography variant="subtitle2" fontWeight={600} noWrap>
          {t('subscriptions.debugTitle')}: {link?.name || id}
        </Typography>
        <Box sx={{ flex: 1 }} />
        <Button
          size="small"
          variant="contained"
          startIcon={<PlayArrowIcon fontSize="small" />}
          disabled={running}
          onClick={runDebug}
        >
          {t('scripts.runNow')}
        </Button>
      </Stack>,
    );
    return () => setToolbarContent(null);
  }, [setToolbarContent, navigate, link, id, running, runDebug, t]);

  const requestControlFields = useMemo(() => {
    const list = [];
    for (const s of scriptsMeta) {
      for (const [key, def] of Object.entries(s.configureSchema || {})) {
        if (def.requestControl?.enabled) {
          list.push({ scriptName: s.name, key, def });
        }
      }
    }
    return list;
  }, [scriptsMeta]);

  const rawHttpText = useMemo(() => {
    if (!debugOutput || debugOutput.error) return '';
    const reqHeaders = Object.entries(debugOutput.request?.headers || {})
      .map(([k, v]) => `${k}: ${v}`)
      .join('\n');
    const resHeaders = Object.entries(debugOutput.response?.headers || {})
      .map(([k, v]) => `${k}: ${v}`)
      .join('\n');
    return [
      `=== REQUEST ===`,
      `${debugOutput.request?.method || 'GET'} ${debugOutput.request?.url || ''} HTTP/1.1`,
      reqHeaders,
      ``,
      `=== RESPONSE (${debugOutput.response?.statusCode}, ${debugOutput.response?.byteLength} bytes, ${debugOutput.durationMs}ms) ===`,
      resHeaders,
      ``,
      debugOutput.response?.body || '',
    ].join('\n');
  }, [debugOutput]);

  const bubbleSx = {
    p: 2.75,
    borderRadius: '26px',
    bgcolor: 'var(--sub-card-bg)',
    boxShadow: 'var(--sub-card-shadow)',
    minWidth: 0,
  };
  const hasConfigFields = scriptsMeta.some(
    (s) => Object.keys(s.configureSchema || {}).length > 0,
  );
  const hasOutput = Boolean(debugOutput);

  return (
    <Box sx={{ width: '100%', maxWidth: 1480, mx: 'auto', py: 0.5, pb: 2 }}>
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: hasOutput
            ? { xs: '1fr', lg: 'minmax(380px, 0.92fr) minmax(0, 1.15fr)' }
            : hasConfigFields
              ? { xs: '1fr', lg: 'repeat(2, minmax(0, 1fr))' }
              : '1fr',
          gap: 2.25,
          alignItems: 'start',
        }}
      >
        <Stack spacing={2.25} sx={{ minWidth: 0 }}>
          <Box sx={bubbleSx}>
            <Typography variant="subtitle1" fontWeight={600} gutterBottom>
              {t('subscriptions.debugRequestSection')}
            </Typography>
            <Grid container spacing={1.5} sx={{ mt: 0.5 }}>
              <Grid size={{ xs: 12, sm: 6 }}>
                <TextField
                  size="small"
                  fullWidth
                  label={t('subscriptions.logUserAgent')}
                  autoComplete="off"
                  value={userAgent}
                  onChange={(e) => setUserAgent(e.target.value)}
                />
              </Grid>
              <Grid size={{ xs: 6, sm: 3 }}>
                <FormControlLabel
                  control={
                    <Switch
                      size="small"
                      checked={securityAudit}
                      onChange={(e) => setSecurityAudit(e.target.checked)}
                    />
                  }
                  label={t('scripts.auditSwitch')}
                />
              </Grid>
              <Grid size={{ xs: 6, sm: 3 }}>
                <FormControlLabel
                  control={
                    <Switch
                      size="small"
                      checked={bypassCache}
                      onChange={(e) => setBypassCache(e.target.checked)}
                    />
                  }
                  label={t('subscriptions.bypassCache')}
                />
              </Grid>

              {requestControlFields.map(({ scriptName, key, def }) => {
                const label = resolveLocalizedText(def.name, i18n.language) || key;
                const isQuery = Boolean(def.requestControl.query);
                const paramName = isQuery ? def.requestControl.query : def.requestControl.header;
                const currentVal = isQuery
                  ? queryParams[paramName] ?? ''
                  : headerParams[paramName] ?? '';
                const setVal = (v) =>
                  isQuery
                    ? setQueryParams((p) => ({ ...p, [paramName]: v }))
                    : setHeaderParams((p) => ({ ...p, [paramName]: v }));

                return (
                  <Grid key={`${scriptName}-${key}`} size={{ xs: 12, sm: 6 }}>
                    <FieldHint description={def.description}>
                      <TextField
                        size="small"
                        fullWidth
                        autoComplete="off"
                        label={`${label} [${isQuery ? `Query: ${paramName}` : `Header: ${paramName}`}]`}
                        value={currentVal}
                        onChange={(e) => setVal(e.target.value)}
                      />
                    </FieldHint>
                  </Grid>
                );
              })}
            </Grid>
          </Box>

          {hasConfigFields && hasOutput && (
            <Box sx={bubbleSx}>
              <Typography variant="subtitle1" fontWeight={600} sx={{ mb: 1.5 }}>
                {t('subscriptions.configSectionTitle')}
              </Typography>
              <PipelineConfigForm
                scripts={scriptsMeta}
                values={configValues}
                onChange={(scriptId, key, nextV) =>
                  setConfigValues((p) => ({
                    ...p,
                    [scriptId]: { ...(p[scriptId] || {}), [key]: nextV },
                  }))
                }
              />
            </Box>
          )}
        </Stack>

        {hasConfigFields && !hasOutput && (
          <Box sx={bubbleSx}>
            <Typography variant="subtitle1" fontWeight={600} sx={{ mb: 1.5 }}>
              {t('subscriptions.configSectionTitle')}
            </Typography>
            <PipelineConfigForm
              scripts={scriptsMeta}
              values={configValues}
              onChange={(scriptId, key, nextV) =>
                setConfigValues((p) => ({
                  ...p,
                  [scriptId]: { ...(p[scriptId] || {}), [key]: nextV },
                }))
              }
            />
          </Box>
        )}

        {debugOutput && (
          <Box sx={bubbleSx}>
            {debugOutput.error ? (
              <PlainHint severity="error">{debugOutput.error}</PlainHint>
            ) : (
              <>
                <Stack
                  direction="row"
                  justifyContent="space-between"
                  alignItems="center"
                  flexWrap="wrap"
                  gap={1}
                  sx={{ mb: 1.75 }}
                >
                  <Tabs
                    value={resultTab}
                    onChange={(_, v) => setResultTab(v)}
                    sx={{
                      minHeight: 36,
                      p: 0.4,
                      borderRadius: '9999px',
                      bgcolor: 'var(--sub-surface-container)',
                      '& .MuiTabs-indicator': { display: 'none' },
                      '& .MuiTab-root': {
                        minHeight: 30,
                        py: 0.4,
                        px: 1.75,
                        borderRadius: '9999px',
                        '&.Mui-selected': {
                          bgcolor: 'var(--sub-card-bg)',
                          color: 'primary.main',
                          fontWeight: 600,
                        },
                      },
                    }}
                  >
                    <Tab label={t('subscriptions.rawHttpTab')} />
                    <Tab label={t('scripts.auditTab')} />
                  </Tabs>
                  <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
                    <Chip
                      size="small"
                      color={debugOutput.response.statusCode < 400 ? 'success' : 'error'}
                      label={`HTTP ${debugOutput.response.statusCode}`}
                    />
                    <Chip size="small" variant="outlined" label={`${debugOutput.durationMs} ms`} />
                    <Chip size="small" variant="outlined" label={`${debugOutput.response.byteLength} B`} />
                  </Stack>
                </Stack>

                {resultTab === 0 ? (
                  <CodeEditor value={rawHttpText} language="json" readOnly />
                ) : debugOutput.audit ? (
                  <Stack spacing={1.75}>
                    <Box>
                      <Typography variant="subtitle2" gutterBottom>{t('scripts.permissionsUsed')}</Typography>
                      <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap>
                        {debugOutput.audit.permissions.map((p) => (
                          <Chip key={p} size="small" label={p} variant="outlined" />
                        ))}
                      </Stack>
                    </Box>
                    <Box>
                      <Typography variant="subtitle2" gutterBottom>{t('scripts.urlsAccessed')}</Typography>
                      {debugOutput.audit.accessedUrls.length === 0 ? (
                        <Typography variant="body2" color="text.secondary">{t('common.none')}</Typography>
                      ) : (
                        debugOutput.audit.accessedUrls.map((u, i) => (
                          <Typography key={i} variant="body2">
                            [{u.via}] {u.url} (HTTP {u.status})
                          </Typography>
                        ))
                      )}
                    </Box>
                    <Box>
                      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 0.75 }}>
                        <Typography variant="subtitle2">{t('scripts.logsOutput')}</Typography>
                        {debugOutput.audit.logs.length > 0 && (
                          <ClipboardActions
                            value={debugOutput.audit.logs
                              .map((l) => `[${l.level.toUpperCase()}] (${l.scriptName}) ${l.message}`)
                              .join('\n')}
                            readOnly
                            compact
                          />
                        )}
                      </Stack>
                      <Box sx={{ fontFamily: 'monospace', fontSize: 12, p: 1.5, bgcolor: 'var(--sub-surface-container)', borderRadius: '16px' }}>
                        {debugOutput.audit.logs.length === 0
                          ? t('scripts.noLogs')
                          : debugOutput.audit.logs.map((l, i) => (
                              <div key={i}>
                                [{l.level.toUpperCase()}] ({l.scriptName}) {l.message}
                              </div>
                            ))}
                      </Box>
                    </Box>
                  </Stack>
                ) : (
                  <PlainHint>{t('scripts.noAudit')}</PlainHint>
                )}
              </>
            )}
          </Box>
        )}
      </Box>
    </Box>
  );
}
