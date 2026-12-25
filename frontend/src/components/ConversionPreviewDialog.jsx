import React, { useState, useMemo } from 'react';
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
  enableOverride = true,
  groups = [],
  overrides = [],
  overridePipelines = [],
}) {
  if (!nodes || nodes.length === 0) {
    return { text: '', cycles: [], error: '', lang: target === 'mihomo' ? 'yaml' : 'json' };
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
      const split = createSingBoxProducer({ ua: navigator.userAgent }).produceSplit(nodes, {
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
    const split = createMihomoProducer({ ua: navigator.userAgent }).produceSplit(nodes, {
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
    return { text: '', cycles: [], error: err.message, lang: target === 'mihomo' ? 'yaml' : 'json' };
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
  // Default preview target is SubScript's canonical internal object for easy scripting & debugging
  const [target, setTarget] = useState('internal');
  const [enableOverride, setEnableOverride] = useState(true);

  const preview = useMemo(() => {
    if (!open) return { text: '', cycles: [], error: '', lang: 'json' };
    return buildConversionPreview({ nodes, target, enableOverride, groups, overrides, overridePipelines });
  }, [open, nodes, target, enableOverride, groups, overrides, overridePipelines]);

  return (
    <AppDialog open={open} onClose={onClose} maxWidth="md" fullWidth>
      <DialogHeader
        title={title || t('nodes.exportTitle', { count: nodes.length })}
        onClose={onClose}
      />
      <DialogContent dividers>
        <Stack spacing={1.5}>
          <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" spacing={1}>
            <FormControl size="small" sx={{ minWidth: 210 }}>
              <InputLabel>{t('overrides.target')}</InputLabel>
              <Select
                label={t('overrides.target')}
                value={target}
                onChange={(e) => setTarget(e.target.value)}
              >
                <MenuItem value="internal">{t('nodes.previewInternal')} (JSON)</MenuItem>
                {TARGET_PLATFORMS.map((p) => (
                  <MenuItem key={p.id} value={p.id}>
                    {p.label} ({p.defaultFormat.toUpperCase()})
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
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
