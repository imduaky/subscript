import React, { useState, useEffect } from 'react';
import {
  Button,
  DialogActions,
  DialogContent,
  Divider,
  FormControl,
  Grid,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
} from '@mui/material';
import SaveIcon from '@mui/icons-material/Save';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import yaml from 'js-yaml';
import { useTranslation } from 'react-i18next';
import { TARGET_PLATFORMS } from '@subscript/core';
import { useApp } from '../context/AppContext.jsx';
import { localDb } from '../services/localDb.js';
import { NO_PM_SLOT_PROPS } from '../utils/uiHelpers.js';
import AppDialog from './AppDialog.jsx';
import DialogHeader from './DialogHeader.jsx';
import CodeEditor from './CodeEditor.jsx';
import CodeWorkspaceDialog from './CodeWorkspaceDialog.jsx';
import VersionRangeInput from './VersionRangeInput.jsx';
import LabelEditor from './LabelEditor.jsx';
import RemoteCacheFields from './RemoteCacheFields.jsx';

export const OVERRIDE_TEMPLATES = {
  js: `export default function (node, { rawNode, lib, targetPlatform, version, labels }) {\n  // rawNode is immutable; node is mutable\n  return node;\n}\n`,
  json: `{\n  \n}\n`,
  yaml: `# Native override fields\n{}\n`,
};

/**
 * Reusable Create / Edit Named Override Dialog (strictly platform-specific; cross-platform logic lives in NodeScript).
 */
export default function OverrideFormDialog({
  open,
  onClose,
  editing = null,
  defaultTarget = '',
  allOverrides = [],
  onSaved,
}) {
  const { t } = useTranslation();
  const { mode, request, notify } = useApp();
  const isBackend = mode === 'backend';

  const [name, setName] = useState('');
  const [target, setTarget] = useState(defaultTarget || TARGET_PLATFORMS[0]?.id || 'sing-box');
  const [format, setFormat] = useState('js');
  const [versionRange, setVersionRange] = useState('');
  const [sourceType, setSourceType] = useState('inline');
  const [remoteUrl, setRemoteUrl] = useState('');
  const [cacheEnabled, setCacheEnabled] = useState(true);
  const [cacheTtl, setCacheTtl] = useState(300);
  const [cacheKey, setCacheKey] = useState('');
  const [labels, setLabels] = useState({});
  const [contentText, setContentText] = useState(OVERRIDE_TEMPLATES.js);
  const [ideOpen, setIdeOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      const fmt = editing.format || 'json';
      setName(editing.name || '');
      setTarget(editing.target || defaultTarget || TARGET_PLATFORMS[0]?.id || 'sing-box');
      setFormat(fmt);
      setVersionRange(editing.versionRange || '');
      setSourceType(editing.sourceType || 'inline');
      setRemoteUrl(editing.remoteUrl || '');
      setCacheEnabled(editing.cacheEnabled !== false);
      setCacheTtl(editing.cacheTtl || 300);
      setCacheKey(editing.cacheKey || '');
      setLabels(editing.labels || {});
      setContentText(
        editing.sourceType === 'remote'
          ? OVERRIDE_TEMPLATES[fmt]
          : fmt === 'js'
            ? String(editing.content || OVERRIDE_TEMPLATES.js)
            : fmt === 'yaml'
              ? yaml.dump(editing.content || {}, { indent: 2 })
              : JSON.stringify(editing.content || {}, null, 2),
      );
    } else {
      setName('');
      setTarget(defaultTarget || TARGET_PLATFORMS[0]?.id || 'sing-box');
      setFormat('js');
      setVersionRange('');
      setSourceType('inline');
      setRemoteUrl('');
      setCacheEnabled(true);
      setCacheTtl(300);
      setCacheKey('');
      setLabels({});
      setContentText(OVERRIDE_TEMPLATES.js);
    }
  }, [open, editing, defaultTarget]);

  const handleFormatChange = (nextFmt) => {
    const isUntouched = !contentText.trim() || Object.values(OVERRIDE_TEMPLATES).includes(contentText);
    setFormat(nextFmt);
    if (isUntouched) {
      setContentText(OVERRIDE_TEMPLATES[nextFmt] || '');
    }
  };

  const handleSave = async () => {
    try {
      let payloadContent = contentText;
      if (sourceType === 'inline' && format !== 'js') {
        const loaded = yaml.load(contentText);
        const parsed = loaded === undefined || loaded === null ? {} : loaded;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error(t('overrides.invalidObject'));
        }
        payloadContent = parsed;
      }
      const body = {
        name,
        target,
        format,
        versionRange,
        sourceType: isBackend ? sourceType : 'inline',
        remoteUrl,
        cacheEnabled,
        cacheTtl: Number(cacheTtl || 300),
        cacheKey,
        labels,
        content: payloadContent,
      };

      let saved = null;
      if (isBackend) {
        const res = editing
          ? await request(`/api/overrides/${editing.id}`, { method: 'PUT', body })
          : await request('/api/overrides', { method: 'POST', body });
        saved = res.override;
      } else {
        saved = await localDb.save('overrides', editing ? { ...editing, ...body } : body);
      }
      notify(t('common.saved'), 'success');
      if (onSaved) await onSaved(saved);
      onClose();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const isAnon = Boolean(editing?.isAnonymous);
  const canSubmit =
    Boolean(name.trim()) &&
    (sourceType === 'remote' ? Boolean(remoteUrl.trim()) : Boolean(contentText.trim()));

  const dialogTitle = editing ? t('overrides.editOverride') : t('overrides.createOverride');

  return (
    <>
      <AppDialog open={open} onClose={onClose} maxWidth="md" fullWidth>
        <DialogHeader title={dialogTitle} onClose={onClose} />
        <DialogContent dividers>
          <Stack spacing={2} sx={{ pt: 0.5 }}>
            <Grid container spacing={1.5}>
              <Grid size={{ xs: 12, sm: isBackend ? 4 : 5 }}>
                <TextField
                  label={t('common.name')}
                  fullWidth
                  size="small"
                  required
                  slotProps={NO_PM_SLOT_PROPS}
                  disabled={isAnon}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </Grid>
            <Grid size={{ xs: 6, sm: isBackend ? 3 : 3.5 }}>
              <FormControl fullWidth size="small" required disabled={isAnon}>
                <InputLabel>{t('overrides.target')}</InputLabel>
                <Select label={t('overrides.target')} value={target} onChange={(e) => setTarget(e.target.value)}>
                  {TARGET_PLATFORMS.map((p) => (
                    <MenuItem key={p.id} value={p.id}>
                      {p.label}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </Grid>
            <Grid size={{ xs: 6, sm: isBackend ? 2.5 : 3.5 }}>
              <FormControl fullWidth size="small" required disabled={isAnon}>
                <InputLabel>{t('overrides.format')}</InputLabel>
                <Select
                  label={t('overrides.format')}
                  value={format}
                  onChange={(e) => handleFormatChange(e.target.value)}
                >
                  <MenuItem value="js">JavaScript</MenuItem>
                  <MenuItem value="json">JSON</MenuItem>
                  <MenuItem value="yaml">YAML</MenuItem>
                </Select>
              </FormControl>
            </Grid>
            {isBackend && (
              <Grid size={{ xs: 12, sm: 2.5 }}>
                <FormControl fullWidth size="small" required disabled={isAnon}>
                  <InputLabel>{t('common.sourceType')}</InputLabel>
                  <Select
                    label={t('common.sourceType')}
                    value={sourceType}
                    onChange={(e) => setSourceType(e.target.value)}
                  >
                    <MenuItem value="inline">{t('common.inlineSource')}</MenuItem>
                    <MenuItem value="remote">{t('common.remoteSource')}</MenuItem>
                  </Select>
                </FormControl>
              </Grid>
            )}
          </Grid>

          {!isAnon && (
            <VersionRangeInput target={target} value={versionRange} onChange={setVersionRange} />
          )}

          {isBackend && sourceType === 'remote' ? (
            <RemoteCacheFields
              remoteUrl={remoteUrl}
              onRemoteUrlChange={setRemoteUrl}
              cacheEnabled={cacheEnabled}
              onCacheEnabledChange={setCacheEnabled}
              cacheTtl={cacheTtl}
              onCacheTtlChange={setCacheTtl}
              cacheKey={cacheKey}
              onCacheKeyChange={setCacheKey}
              disabled={isAnon}
            />
          ) : (
            <Stack spacing={1}>
              <Stack direction="row" justifyContent="flex-end">
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<OpenInNewIcon fontSize="small" />}
                  onClick={() => setIdeOpen(true)}
                >
                  {t('scripts.openEditor')}
                </Button>
              </Stack>
              <CodeEditor
                value={contentText}
                onChange={setContentText}
                language={format === 'js' ? 'javascript' : format}
                ideKind={format === 'js' ? 'override' : ''}
                readOnly={isAnon}
              />
            </Stack>
          )}

          {!isAnon && (
            <>
              <Divider />
              <LabelEditor labels={labels} onChange={setLabels} allItems={allOverrides} />
            </>
          )}
        </Stack>
      </DialogContent>
        {!isAnon && (
          <DialogActions>
            <Button variant="contained" startIcon={<SaveIcon />} onClick={handleSave} disabled={!canSubmit}>
              {t('common.save')}
            </Button>
          </DialogActions>
        )}
      </AppDialog>

      <CodeWorkspaceDialog
        open={ideOpen}
        onClose={() => setIdeOpen(false)}
        mode="override"
        language={format === 'js' ? 'javascript' : format}
        value={contentText}
        defaultTemplate={OVERRIDE_TEMPLATES[format] || OVERRIDE_TEMPLATES.js}
        title={name ? `${dialogTitle} · ${name}` : dialogTitle}
        readOnly={isAnon}
        onApply={(nextText) => setContentText(nextText)}
      />
    </>
  );
}
