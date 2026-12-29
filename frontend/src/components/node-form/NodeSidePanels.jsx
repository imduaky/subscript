import React from 'react';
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
  Select,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import {
  TARGET_PLATFORMS,
  MUX_PROTOCOLS,
  TLS_VERSIONS,
  UTLS_FINGERPRINTS,
  getPlatformChannels,
  getPlatformVersions,
} from '@subscript/core';
import {
  NO_PM_SLOT_PROPS,
  extractOverrideBinding,
  copyTextWithToast,
} from '../../utils/uiHelpers.js';
import CodeEditor from '../CodeEditor.jsx';
import PlainHint from '../PlainHint.jsx';
import { OVERRIDE_TEMPLATES } from '../OverrideFormDialog.jsx';
import CommaListField from './CommaListField.jsx';
import { nextLocalUid } from './nodeFormUtils.js';

/**
 * Pure side-panel content builder for NodeFormDialog's desktop multi-window stack & mobile sub-pages.
 */
export function renderNodeSidePanel(
  panelId,
  {
    t,
    notify,
    isBackend,
    draft,
    updateConfig,
    updateTls,
    previewTarget,
    setPreviewTarget,
    previewChannel,
    setPreviewChannel,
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
    onRequestCreateNamedOverride,
    onOpenAnonOverrideEditor,
  },
) {
  if (panelId === 'preview') {
    const previewChannels = previewTarget !== 'internal' ? getPlatformChannels(previewTarget) : [];
    const previewVersions =
      previewTarget !== 'internal' ? getPlatformVersions(previewTarget, previewChannel) : [];
    return {
      title: t('nodes.livePreviewTitle'),
      body: (
        <Stack spacing={1.5}>
          <Stack
            direction="row"
            spacing={1}
            alignItems="center"
            justifyContent="space-between"
            flexWrap="wrap"
            gap={1}
          >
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
            {previewTarget !== 'internal' && (
              <FormControlLabel
                control={
                  <Switch
                    size="small"
                    checked={previewEnableOverride}
                    onChange={(e) => setPreviewEnableOverride(e.target.checked)}
                  />
                }
                label={<Typography variant="caption">{t('nodes.enableOverride')}</Typography>}
                sx={{ m: 0 }}
              />
            )}
          </Stack>
          {previewTarget !== 'internal' && (
            <Stack direction="row" spacing={1} alignItems="center">
              {previewChannels.length > 1 && (
                <FormControl size="small" sx={{ minWidth: 112 }}>
                  <InputLabel>{t('nodes.versionChannel')}</InputLabel>
                  <Select
                    label={t('nodes.versionChannel')}
                    value={previewChannel}
                    onChange={(e) => setPreviewChannel(e.target.value)}
                  >
                    {previewChannels.map((ch) => (
                      <MenuItem key={ch} value={ch}>
                        {ch === 'testing' ? t('nodes.channelTesting') : t('nodes.channelStable')}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
              )}
              {previewVersions.length > 0 && (
                <FormControl size="small" sx={{ flex: 1, minWidth: 130 }}>
                  <InputLabel>{t('nodes.targetVersion')}</InputLabel>
                  <Select
                    label={t('nodes.targetVersion')}
                    value={
                      previewVersions.includes(previewVersion) ? previewVersion : previewVersions[0]
                    }
                    onChange={(e) => setPreviewVersion(e.target.value)}
                  >
                    {previewVersions.map((ver) => (
                      <MenuItem key={ver} value={ver}>
                        {ver}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
              )}
            </Stack>
          )}
          {livePreview?.error && <PlainHint severity="error">{livePreview.error}</PlainHint>}
          <CodeEditor
            value={livePreview?.text || ''}
            language={livePreview?.lang || 'json'}
            minHeight="200px"
            maxHeight="52vh"
            readOnly
          />
          <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Button
              size="small"
              variant="outlined"
              startIcon={<ContentCopyIcon fontSize="small" />}
              disabled={!livePreview?.text}
              onClick={() => copyTextWithToast(livePreview?.text || '', notify, t('common.copied'))}
            >
              {t('common.copy')}
            </Button>
          </Box>
        </Stack>
      ),
    };
  }

  if (panelId === 'tls') {
    const tls = draft.config.tls || {};
    const utlsFp = tls.utls?.enabled ? tls.utls.fingerprint : tls.utls_fingerprint || '';
    return {
      title: t('nodes.tlsSettings'),
      body: (
        <Stack spacing={1.75}>
          <Stack direction="row" spacing={1.5} flexWrap="wrap">
            <FormControlLabel
              control={
                <Checkbox
                  size="small"
                  checked={Boolean(tls.insecure)}
                  onChange={(e) => updateTls({ enabled: true, insecure: e.target.checked })}
                />
              }
              label={t('nodes.tlsInsecure')}
            />
            <FormControlLabel
              control={
                <Checkbox
                  size="small"
                  checked={Boolean(tls.disable_sni)}
                  onChange={(e) => updateTls({ enabled: true, disable_sni: e.target.checked })}
                />
              }
              label={t('nodes.tlsDisableSni')}
            />
          </Stack>

          <TextField
            size="small"
            fullWidth
            label={t('nodes.tlsServerName')}
            slotProps={NO_PM_SLOT_PROPS}
            value={tls.server_name || ''}
            onChange={(e) => updateTls({ enabled: true, server_name: e.target.value })}
          />
          <CommaListField
            label={t('nodes.tlsAlpn')}
            value={tls.alpn}
            onChange={(list) => updateTls({ enabled: true, alpn: list })}
          />
          <Grid container spacing={1.25}>
            <Grid size={6}>
              <FormControl fullWidth size="small">
                <InputLabel>{t('common.minVersion')}</InputLabel>
                <Select
                  label={t('common.minVersion')}
                  value={tls.min_version || ''}
                  onChange={(e) => updateTls({ enabled: true, min_version: e.target.value })}
                >
                  {TLS_VERSIONS.map((v) => (
                    <MenuItem key={v} value={v}>
                      {v || t('common.defaultOption')}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </Grid>
            <Grid size={6}>
              <FormControl fullWidth size="small">
                <InputLabel>{t('common.maxVersion')}</InputLabel>
                <Select
                  label={t('common.maxVersion')}
                  value={tls.max_version || ''}
                  onChange={(e) => updateTls({ enabled: true, max_version: e.target.value })}
                >
                  {TLS_VERSIONS.map((v) => (
                    <MenuItem key={v} value={v}>
                      {v || t('common.defaultOption')}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </Grid>
          </Grid>

          <CommaListField
            label={t('nodes.tlsCipherSuites')}
            value={tls.cipher_suites}
            onChange={(list) => updateTls({ enabled: true, cipher_suites: list })}
          />
          <TextField
            size="small"
            fullWidth
            multiline
            minRows={2}
            label={t('nodes.tlsCertificate')}
            slotProps={NO_PM_SLOT_PROPS}
            value={tls.certificate || ''}
            onChange={(e) => updateTls({ enabled: true, certificate: e.target.value })}
          />

          <Divider />
          <FormControl fullWidth size="small">
            <InputLabel>{t('nodes.utlsFingerprint')}</InputLabel>
            <Select
              label={t('nodes.utlsFingerprint')}
              value={utlsFp}
              onChange={(e) =>
                updateTls({
                  enabled: true,
                  utls_fingerprint: e.target.value,
                  utls: e.target.value ? { enabled: true, fingerprint: e.target.value } : undefined,
                })
              }
            >
              {UTLS_FINGERPRINTS.map((fp) => (
                <MenuItem key={fp} value={fp}>
                  {fp || t('common.disabledOption')}
                </MenuItem>
              ))}
            </Select>
          </FormControl>

          <Divider />
          <FormControlLabel
            control={
              <Switch
                size="small"
                checked={Boolean(tls.reality?.enabled)}
                onChange={(e) =>
                  updateTls({
                    enabled: true,
                    reality: { ...(tls.reality || {}), enabled: e.target.checked },
                  })
                }
              />
            }
            label={t('nodes.realityEnabled')}
          />
          {tls.reality?.enabled && (
            <Stack spacing={1.25}>
              <TextField
                size="small"
                fullWidth
                required
                label="reality.public_key"
                slotProps={NO_PM_SLOT_PROPS}
                value={tls.reality?.public_key || ''}
                onChange={(e) =>
                  updateTls({
                    enabled: true,
                    reality: { ...tls.reality, enabled: true, public_key: e.target.value },
                  })
                }
              />
              <TextField
                size="small"
                fullWidth
                label="reality.short_id"
                slotProps={NO_PM_SLOT_PROPS}
                value={tls.reality?.short_id || ''}
                onChange={(e) =>
                  updateTls({
                    enabled: true,
                    reality: { ...tls.reality, enabled: true, short_id: e.target.value },
                  })
                }
              />
            </Stack>
          )}

          <Divider />
          <FormControlLabel
            control={
              <Switch
                size="small"
                checked={Boolean(tls.ech?.enabled)}
                onChange={(e) =>
                  updateTls({
                    enabled: true,
                    ech: { ...(tls.ech || {}), enabled: e.target.checked },
                  })
                }
              />
            }
            label={t('nodes.echEnabled')}
          />
          {tls.ech?.enabled && (
            <Stack spacing={1.25}>
              <FormControlLabel
                control={
                  <Checkbox
                    size="small"
                    checked={Boolean(tls.ech?.pq_signature_schemes_enabled)}
                    onChange={(e) =>
                      updateTls({
                        enabled: true,
                        ech: { ...tls.ech, pq_signature_schemes_enabled: e.target.checked },
                      })
                    }
                  />
                }
                label="pq_signature_schemes_enabled"
              />
              <CommaListField
                label="ech.config"
                value={tls.ech?.config}
                onChange={(list) =>
                  updateTls({
                    enabled: true,
                    ech: { ...tls.ech, config: list },
                  })
                }
              />
            </Stack>
          )}
        </Stack>
      ),
    };
  }

  if (panelId === 'mux') {
    return {
      title: t('nodes.muxConfig'),
      body: (
        <Stack spacing={1.75}>
          <FormControl fullWidth size="small">
            <InputLabel>{t('nodes.muxProtocol')}</InputLabel>
            <Select
              label={t('nodes.muxProtocol')}
              value={draft.config.multiplex?.protocol || 'h2mux'}
              onChange={(e) =>
                updateConfig('multiplex', {
                  ...(draft.config.multiplex || {}),
                  enabled: true,
                  protocol: e.target.value,
                })
              }
            >
              {MUX_PROTOCOLS.map((p) => (
                <MenuItem key={p} value={p}>
                  {p}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          <TextField
            size="small"
            type="number"
            label="max_connections"
            slotProps={NO_PM_SLOT_PROPS}
            value={draft.config.multiplex?.max_connections ?? 4}
            onChange={(e) =>
              updateConfig('multiplex', {
                ...(draft.config.multiplex || {}),
                enabled: true,
                max_connections: Number(e.target.value),
              })
            }
          />
          <TextField
            size="small"
            type="number"
            label="min_streams"
            slotProps={NO_PM_SLOT_PROPS}
            value={draft.config.multiplex?.min_streams ?? 4}
            onChange={(e) =>
              updateConfig('multiplex', {
                ...(draft.config.multiplex || {}),
                enabled: true,
                min_streams: Number(e.target.value),
              })
            }
          />
          <FormControlLabel
            control={
              <Checkbox
                size="small"
                checked={Boolean(draft.config.multiplex?.padding)}
                onChange={(e) =>
                  updateConfig('multiplex', {
                    ...(draft.config.multiplex || {}),
                    enabled: true,
                    padding: e.target.checked,
                  })
                }
              />
            }
            label={t('nodes.muxPadding')}
          />
        </Stack>
      ),
    };
  }

  if (panelId === 'uot') {
    return {
      title: t('nodes.uotConfig'),
      body: (
        <Stack spacing={1.75}>
          <FormControl fullWidth size="small">
            <InputLabel>{t('nodes.uotVersion')}</InputLabel>
            <Select
              label={t('nodes.uotVersion')}
              value={draft.config.udp_over_tcp?.version ?? 2}
              onChange={(e) =>
                updateConfig('udp_over_tcp', {
                  ...(draft.config.udp_over_tcp || {}),
                  enabled: true,
                  version: Number(e.target.value),
                })
              }
            >
              <MenuItem value={1}>v1</MenuItem>
              <MenuItem value={2}>v2</MenuItem>
            </Select>
          </FormControl>
        </Stack>
      ),
    };
  }

  if (panelId === 'add-override') {
    return {
      title: t('nodes.addOverrideBtn'),
      body: (
        <Stack spacing={1.75}>
          <FormControl fullWidth size="small" required>
            <InputLabel>{t('overrides.target')}</InputLabel>
            <Select
              label={t('overrides.target')}
              value={addingOverrideTarget}
              onChange={(e) => setAddingOverrideTarget(e.target.value)}
            >
              {TARGET_PLATFORMS.map((p) => (
                <MenuItem key={p.id} value={p.id}>
                  {p.label}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          <Button
            variant="contained"
            onClick={() => {
              closePanel('add-override');
              openOverridePanelForTarget(addingOverrideTarget);
            }}
          >
            {t('common.confirm')}
          </Button>
        </Stack>
      ),
    };
  }

  if (panelId.startsWith('override:')) {
    const targetId = panelId.slice('override:'.length);
    const platformLabel = TARGET_PLATFORMS.find((p) => p.id === targetId)?.label || targetId;
    const targetOverrides = allOverrides.filter((o) => o.target === targetId && !o.isAnonymous);
    const binding = extractOverrideBinding(draft.overrides?.[targetId]);
    const anonList = anonDraftLists[targetId] || [];
    const parseErr = anonParseErrors[targetId] || '';
    const useAnon = Boolean(anonModeByTarget[targetId]);

    return {
      title: t('nodes.overridePanelTitle', { platform: platformLabel }),
      body: (
        <Stack spacing={1.75}>
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <FormControlLabel
              control={
                <Switch
                  size="small"
                  checked={useAnon}
                  onChange={(e) => toggleTargetAnonMode(targetId, e.target.checked)}
                />
              }
              label={
                <Typography variant="body2" fontWeight={500}>
                  {t('nodes.useAnonymousOverride')}
                </Typography>
              }
              sx={{ m: 0 }}
            />
            {!useAnon ? (
              <Button
                size="small"
                startIcon={<AddIcon fontSize="small" />}
                onClick={() => onRequestCreateNamedOverride(targetId)}
              >
                {t('nodes.createNamedOverrideInline')}
              </Button>
            ) : (
              <Button
                size="small"
                variant="outlined"
                startIcon={<AddIcon fontSize="small" />}
                onClick={() => {
                  const next = [
                    ...anonList,
                    { _uid: nextLocalUid('anon'), format: 'js', text: OVERRIDE_TEMPLATES.js },
                  ];
                  syncAnonListToDraft(targetId, next);
                }}
              >
                {t('nodes.addAnonOverride')}
              </Button>
            )}
          </Stack>

          {!useAnon ? (
            <Stack spacing={1.25}>
              <FormControl fullWidth size="small">
                <InputLabel>{t('nodes.namedOverride')}</InputLabel>
                <Select
                  multiple
                  label={t('nodes.namedOverride')}
                  value={binding.overrideIds}
                  onChange={(e) => updateTargetBinding(targetId, { overrideIds: e.target.value })}
                  renderValue={(vals) => (
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                      {vals.map((id) => (
                        <Chip
                          key={id}
                          size="small"
                          label={targetOverrides.find((o) => o.id === id)?.name || id}
                          sx={{ height: 20, fontSize: 11 }}
                        />
                      ))}
                    </Box>
                  )}
                >
                  {targetOverrides.map((ov) => (
                    <MenuItem key={ov.id} value={ov.id}>
                      {ov.name} ({(ov.format || 'json').toUpperCase()})
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>

              {isBackend && allOverridePipelines.length > 0 && (
                <FormControl fullWidth size="small">
                  <InputLabel>{t('nodes.overridePipelines')}</InputLabel>
                  <Select
                    multiple
                    label={t('nodes.overridePipelines')}
                    value={binding.pipelineIds}
                    onChange={(e) => updateTargetBinding(targetId, { pipelineIds: e.target.value })}
                    renderValue={(vals) => (
                      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                        {vals.map((id) => (
                          <Chip
                            key={id}
                            size="small"
                            color="primary"
                            variant="outlined"
                            label={allOverridePipelines.find((p) => p.id === id)?.name || id}
                            sx={{ height: 20, fontSize: 11 }}
                          />
                        ))}
                      </Box>
                    )}
                  >
                    {allOverridePipelines.map((p) => (
                      <MenuItem key={p.id} value={p.id}>
                        {p.name} ({t('pipelines.stepCount', { count: (p.steps || []).length })})
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
              )}
            </Stack>
          ) : (
            <Stack spacing={1}>
              {parseErr && <PlainHint severity="error">{parseErr}</PlainHint>}
              {anonList.map((item, idx) => (
                <Stack
                  key={item._uid || idx}
                  direction="row"
                  justifyContent="space-between"
                  alignItems="center"
                  spacing={1}
                  sx={{
                    px: 1.5,
                    py: 1,
                    border: '1px solid',
                    borderColor: 'divider',
                    borderRadius: '16px',
                    bgcolor: 'var(--sub-surface-low)',
                  }}
                >
                  <Stack direction="row" spacing={1} alignItems="center">
                    <Typography variant="caption" fontWeight={600}>
                      {t('nodes.anonOverrideItem', { index: idx + 1 })}
                    </Typography>
                    <FormControl size="small" sx={{ minWidth: 84 }}>
                      <Select
                        value={item.format}
                        onChange={(e) => {
                          const nextFmt = e.target.value;
                          const isUntouched =
                            !item.text.trim() ||
                            Object.values(OVERRIDE_TEMPLATES).includes(item.text);
                          const nextText = isUntouched ? OVERRIDE_TEMPLATES[nextFmt] : item.text;
                          const nextList = anonList.map((x, i) =>
                            i === idx ? { ...x, format: nextFmt, text: nextText } : x,
                          );
                          syncAnonListToDraft(targetId, nextList);
                        }}
                      >
                        <MenuItem value="js">JS</MenuItem>
                        <MenuItem value="json">JSON</MenuItem>
                        <MenuItem value="yaml">YAML</MenuItem>
                      </Select>
                    </FormControl>
                  </Stack>
                  <Stack direction="row" spacing={0.5} alignItems="center">
                    <Button
                      size="small"
                      variant="outlined"
                      startIcon={<OpenInNewIcon fontSize="small" />}
                      onClick={() => onOpenAnonOverrideEditor?.(targetId, idx)}
                    >
                      {t('scripts.openEditor')}
                    </Button>
                    {anonList.length > 1 && (
                      <IconButton
                        size="small"
                        color="error"
                        onClick={() => {
                          const nextList = anonList.filter((_, i) => i !== idx);
                          syncAnonListToDraft(targetId, nextList);
                        }}
                      >
                        <DeleteIcon fontSize="small" />
                      </IconButton>
                    )}
                  </Stack>
                </Stack>
              ))}
            </Stack>
          )}
        </Stack>
      ),
    };
  }

  return null;
}
