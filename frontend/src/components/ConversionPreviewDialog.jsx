import React, { useState, useMemo, useEffect } from 'react';
import {
  Button,
  DialogActions,
  DialogContent,
  FormControl,
  FormControlLabel,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  Switch,
} from '@mui/material';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import yaml from 'js-yaml';
import { useTranslation } from 'react-i18next';
import {
  TARGET_PLATFORMS,
  getTargetPlatform,
  getPlatformChannels,
  getPlatformDefaultVersion,
  getPlatformVersions,
  attachNodeMeta,
  detectCycles,
  createSingBoxProducer,
  createMihomoProducer,
} from '@subscript/core';
import { useApp } from '../context/AppContext.jsx';
import { copyTextWithToast } from '../utils/uiHelpers.js';
import AppDialog from './AppDialog.jsx';
import DialogHeader from './DialogHeader.jsx';
import CodeEditor from './CodeEditor.jsx';
import PlainHint from './PlainHint.jsx';

export function buildConversionPreview({
  nodes = [],
  target = 'internal',
  version = '',
  channel = 'stable',
  enableOverride = true,
  groups = [],
  overrides = [],
  overridePipelines = [],
}) {
  const fallbackLang = getTargetPlatform(target)?.defaultFormat || 'json';
  if (!nodes || nodes.length === 0) {
    return { text: '', cycles: [], error: '', lang: fallbackLang };
  }
  const overridesById = Object.fromEntries((overrides || []).map((o) => [o.id, o]));
  const overridePipelinesById = Object.fromEntries(
    (overridePipelines || []).filter((p) => p.kind === 'override').map((p) => [p.id, p]),
  );
  try {
    if (target === 'internal') {
      const cycleCheck = detectCycles(nodes, groups);
      const internalNodes = nodes.map(attachNodeMeta);
      const payload = internalNodes.length === 1 ? internalNodes[0] : internalNodes;
      return {
        text: JSON.stringify(payload, null, 2),
        cycles: cycleCheck.cycles || [],
        error: '',
        lang: 'json',
      };
    }
    if (target === 'sing-box') {
      const effectiveVer = version || getPlatformDefaultVersion('sing-box', channel);
      const split = createSingBoxProducer({ version: effectiveVer, channel }).produceSplit(nodes, {
        enableOverride,
        groups,
        overridesById,
        overridePipelinesById,
        allowCycleWarning: true,
      });
      return {
        text: JSON.stringify({ outbounds: split.outbounds, endpoints: split.endpoints }, null, 2),
        cycles: split.cycles || [],
        error: '',
        lang: 'json',
      };
    }
    const effectiveVer = version || getPlatformDefaultVersion('mihomo', 'stable');
    const split = createMihomoProducer({ version: effectiveVer }).produceSplit(nodes, {
      enableOverride,
      groups,
      overridesById,
      overridePipelinesById,
      allowCycleWarning: true,
    });
    return {
      text: yaml.dump({ proxies: split.proxies, 'proxy-groups': split['proxy-groups'] }, { indent: 2 }),
      cycles: split.cycles || [],
      error: '',
      lang: 'yaml',
    };
  } catch (err) {
    return { text: '', cycles: [], error: err.message, lang: fallbackLang };
  }
}

export default function ConversionPreviewDialog({
  open,
  onClose,
  title,
  nodes = [],
  groups = [],
  overrides = [],
  overridePipelines = [],
}) {
  const { t } = useTranslation();
  const { notify } = useApp();
  const [target, setTarget] = useState('internal');
  const [channel, setChannel] = useState('stable');
  const [version, setVersion] = useState('');
  const [enableOverride, setEnableOverride] = useState(true);

  const availableChannels = useMemo(
    () => (target !== 'internal' ? getPlatformChannels(target) : []),
    [target],
  );
  const availableVersions = useMemo(
    () => (target !== 'internal' ? getPlatformVersions(target, channel) : []),
    [target, channel],
  );

  useEffect(() => {
    if (target === 'internal') {
      setChannel('stable');
      setVersion('');
      return;
    }
    const channels = getPlatformChannels(target);
    const nextChannel = channels.includes(channel) ? channel : 'stable';
    if (nextChannel !== channel) setChannel(nextChannel);
    const list = getPlatformVersions(target, nextChannel);
    const defaultVer = getPlatformDefaultVersion(target, nextChannel) || list[0] || '';
    setVersion((prev) => (prev && list.includes(prev) ? prev : defaultVer));
  }, [target, channel]);

  const preview = useMemo(() => {
    if (!open) return { text: '', cycles: [], error: '', lang: 'json' };
    return buildConversionPreview({
      nodes,
      target,
      version,
      channel,
      enableOverride,
      groups,
      overrides,
      overridePipelines,
    });
  }, [open, nodes, target, version, channel, enableOverride, groups, overrides, overridePipelines]);

  return (
    <AppDialog open={open} onClose={onClose} maxWidth="md" fullWidth>
      <DialogHeader
        title={title || t('nodes.exportTitle', { count: nodes.length })}
        onClose={onClose}
      />
      <DialogContent dividers>
        <Stack spacing={1.5}>
          <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1}>
            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
              <FormControl size="small" sx={{ minWidth: 180 }}>
                <InputLabel>{t('overrides.target')}</InputLabel>
                <Select
                  label={t('overrides.target')}
                  value={target}
                  onChange={(e) => {
                    const nextTarget = e.target.value;
                    setTarget(nextTarget);
                    setChannel('stable');
                    setVersion(nextTarget === 'internal' ? '' : getPlatformDefaultVersion(nextTarget, 'stable'));
                  }}
                >
                  <MenuItem value="internal">{t('nodes.previewInternal')} (JSON)</MenuItem>
                  {TARGET_PLATFORMS.map((p) => (
                    <MenuItem key={p.id} value={p.id}>
                      {p.label} ({p.defaultFormat.toUpperCase()})
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>

              {target !== 'internal' && availableChannels.length > 1 && (
                <FormControl size="small" sx={{ minWidth: 120 }}>
                  <InputLabel>{t('nodes.versionChannel')}</InputLabel>
                  <Select
                    label={t('nodes.versionChannel')}
                    value={channel}
                    onChange={(e) => {
                      const nextCh = e.target.value;
                      setChannel(nextCh);
                      setVersion(getPlatformDefaultVersion(target, nextCh));
                    }}
                  >
                    {availableChannels.map((ch) => (
                      <MenuItem key={ch} value={ch}>
                        {ch === 'testing' ? t('nodes.channelTesting') : t('nodes.channelStable')}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
              )}

              {target !== 'internal' && availableVersions.length > 0 && (
                <FormControl size="small" sx={{ minWidth: 145 }}>
                  <InputLabel>{t('nodes.targetVersion')}</InputLabel>
                  <Select
                    label={t('nodes.targetVersion')}
                    value={availableVersions.includes(version) ? version : availableVersions[0]}
                    onChange={(e) => setVersion(e.target.value)}
                  >
                    {availableVersions.map((ver) => (
                      <MenuItem key={ver} value={ver}>
                        {ver}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
              )}
            </Stack>

            {target !== 'internal' && (
              <FormControlLabel
                control={
                  <Switch
                    size="small"
                    checked={enableOverride}
                    onChange={(e) => setEnableOverride(e.target.checked)}
                  />
                }
                label={t('nodes.enableOverride')}
              />
            )}
          </Stack>
          {preview.cycles.length > 0 && (
            <PlainHint severity="error">
              {t('nodes.cyclesFound')} {preview.cycles.map((c) => c.names.join(' -> ')).join(' | ')}
            </PlainHint>
          )}
          {preview.error && <PlainHint severity="error">{preview.error}</PlainHint>}
          <CodeEditor value={preview.text} language={preview.lang} readOnly />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button
          variant="contained"
          startIcon={<ContentCopyIcon />}
          disabled={!preview.text}
          onClick={() => copyTextWithToast(preview.text, notify, t('common.copied'))}
        >
          {t('common.copy')}
        </Button>
      </DialogActions>
    </AppDialog>
  );
}
