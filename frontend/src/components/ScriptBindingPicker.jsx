import React, { useState } from 'react';
import {
  Box,
  Button,
  FormControl,
  FormControlLabel,
  Grid,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  Switch,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import { useTranslation } from 'react-i18next';
import ScriptFormDialog, { SCRIPT_TEMPLATES } from './ScriptFormDialog.jsx';
import CodeWorkspaceDialog from './CodeWorkspaceDialog.jsx';

/**
 * Unified Script Binding Picker for Single Nodes (`kind='node'`), NodeGroups (`kind='node_group'`),
 * and Subscription Sources (`kind='subscribe'`).
 * - Single compact header row: title + Enabled switch + Anonymous switch on the left,
 *   and right-aligned "Open Editor" (when anonymous) or "New Script" (when named).
 */
export default function ScriptBindingPicker({
  kind = 'node_group',
  value = { mode: 'none', scriptId: '', pipelineId: '', anonymousCode: '' },
  onChange,
  scripts = [],
  pipelines = [],
  onScriptCreated,
  title,
  previewContext = null,
}) {
  const { t } = useTranslation();
  const [createOpen, setCreateOpen] = useState(false);
  const [workspaceOpen, setWorkspaceOpen] = useState(false);

  const binding = {
    mode: value?.mode || 'none',
    scriptId: value?.scriptId || '',
    pipelineId: value?.pipelineId || '',
    anonymousCode: value?.anonymousCode || '',
  };

  const matchingScripts = scripts.filter((s) => !s.isAnonymous && s.scriptType === kind);
  const matchingPipelines = pipelines.filter((p) => p.kind === kind);

  const isEnabled = binding.mode !== 'none';
  const isAnonymous = binding.mode === 'anonymous';

  const resolveTemplate = () => SCRIPT_TEMPLATES[kind] || SCRIPT_TEMPLATES.node_group;

  const handleToggleEnabled = (checked) => {
    if (!checked) {
      onChange({ mode: 'none', scriptId: '', pipelineId: '', anonymousCode: '' });
      return;
    }
    if (matchingScripts.length > 0) {
      onChange({ mode: 'script', scriptId: matchingScripts[0].id, pipelineId: '', anonymousCode: '' });
    } else if (matchingPipelines.length > 0) {
      onChange({ mode: 'pipeline', scriptId: '', pipelineId: matchingPipelines[0].id, anonymousCode: '' });
    } else {
      onChange({
        mode: 'anonymous',
        scriptId: '',
        pipelineId: '',
        anonymousCode: resolveTemplate(),
      });
    }
  };

  const handleToggleAnonymous = (checked) => {
    if (checked) {
      const starter =
        binding.anonymousCode && binding.anonymousCode.trim()
          ? binding.anonymousCode
          : resolveTemplate();
      onChange({ mode: 'anonymous', scriptId: '', pipelineId: '', anonymousCode: starter });
    } else if (matchingScripts.length > 0) {
      onChange({
        mode: 'script',
        scriptId: matchingScripts[0].id,
        pipelineId: '',
        anonymousCode: '',
      });
    } else if (matchingPipelines.length > 0) {
      onChange({
        mode: 'pipeline',
        scriptId: '',
        pipelineId: matchingPipelines[0].id,
        anonymousCode: '',
      });
    } else {
      onChange({
        mode: 'script',
        scriptId: '',
        pipelineId: '',
        anonymousCode: '',
      });
    }
  };

  const handleNamedKindChange = (nextMode) => {
    if (nextMode === 'pipeline') {
      onChange({
        mode: 'pipeline',
        scriptId: '',
        pipelineId: binding.pipelineId || matchingPipelines[0]?.id || '',
        anonymousCode: '',
      });
    } else {
      onChange({
        mode: 'script',
        scriptId: binding.scriptId || matchingScripts[0]?.id || '',
        pipelineId: '',
        anonymousCode: '',
      });
    }
  };

  const defaultTitle =
    kind === 'node_group'
      ? t('groups.filterScriptTitle')
      : kind === 'subscribe'
        ? t('sources.scriptTitle')
        : t('nodes.nodeScriptTitle');

  return (
    <Box>
      <Stack
        direction="row"
        justifyContent="space-between"
        alignItems="center"
        flexWrap="wrap"
        gap={1}
        sx={{ mb: isEnabled && !isAnonymous ? 1 : 0 }}
      >
        <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap">
          <Typography variant="subtitle2" fontWeight={600}>
            {title || defaultTitle}
          </Typography>
          <FormControlLabel
            control={
              <Switch
                size="small"
                checked={isEnabled}
                onChange={(e) => handleToggleEnabled(e.target.checked)}
              />
            }
            label={<Typography variant="caption">{t('common.enabled')}</Typography>}
            sx={{ m: 0 }}
          />
          {isEnabled && (
            <FormControlLabel
              control={
                <Switch
                  size="small"
                  checked={isAnonymous}
                  onChange={(e) => handleToggleAnonymous(e.target.checked)}
                />
              }
              label={<Typography variant="caption">{t('scripts.useAnonymousScript')}</Typography>}
              sx={{ m: 0 }}
            />
          )}
        </Stack>

        {isEnabled && !isAnonymous && (
          <Button size="small" startIcon={<AddIcon fontSize="small" />} onClick={() => setCreateOpen(true)}>
            {t('scripts.createScript')}
          </Button>
        )}

        {isEnabled && isAnonymous && (
          <Button
            size="small"
            variant="outlined"
            startIcon={<OpenInNewIcon fontSize="small" />}
            onClick={() => setWorkspaceOpen(true)}
          >
            {t('scripts.openEditor')}
          </Button>
        )}
      </Stack>

      {isEnabled && !isAnonymous && (
        <Grid container spacing={1.5}>
          <Grid size={{ xs: 12, sm: 5 }}>
            <FormControl fullWidth size="small">
              <InputLabel>{t('scripts.bindingMode')}</InputLabel>
              <Select
                label={t('scripts.bindingMode')}
                value={binding.mode === 'pipeline' ? 'pipeline' : 'script'}
                onChange={(e) => handleNamedKindChange(e.target.value)}
              >
                <MenuItem value="script">{t('scripts.bindingScript')}</MenuItem>
                <MenuItem value="pipeline">{t('scripts.bindingPipeline')}</MenuItem>
              </Select>
            </FormControl>
          </Grid>

          {binding.mode === 'script' && (
            <Grid size={{ xs: 12, sm: 7 }}>
              <FormControl fullWidth size="small" required>
                <InputLabel>{t('nav.scripts')}</InputLabel>
                <Select
                  label={t('nav.scripts')}
                  value={matchingScripts.some((s) => s.id === binding.scriptId) ? binding.scriptId : ''}
                  onChange={(e) => onChange({ ...binding, scriptId: e.target.value })}
                >
                  {matchingScripts.map((s) => (
                    <MenuItem key={s.id} value={s.id}>
                      {s.name}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </Grid>
          )}

          {binding.mode === 'pipeline' && (
            <Grid size={{ xs: 12, sm: 7 }}>
              <FormControl fullWidth size="small" required>
                <InputLabel>{t('subscriptions.pipeline')}</InputLabel>
                <Select
                  label={t('subscriptions.pipeline')}
                  value={
                    matchingPipelines.some((p) => p.id === binding.pipelineId) ? binding.pipelineId : ''
                  }
                  onChange={(e) => onChange({ ...binding, pipelineId: e.target.value })}
                >
                  {matchingPipelines.map((p) => (
                    <MenuItem key={p.id} value={p.id}>
                      {p.name} ({t('pipelines.stepCount', { count: (p.steps || []).length })})
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </Grid>
          )}
        </Grid>
      )}

      <CodeWorkspaceDialog
        open={workspaceOpen}
        onClose={() => setWorkspaceOpen(false)}
        mode="script"
        kind={kind}
        language="javascript"
        value={binding.anonymousCode}
        defaultTemplate={resolveTemplate()}
        title={title || defaultTitle}
        previewContext={previewContext}
        onApply={(nextCode) => onChange({ ...binding, anonymousCode: nextCode })}
      />

      <ScriptFormDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        defaultScriptType={kind}
        lockScriptType
        allScripts={scripts}
        onSaved={async (created) => {
          if (onScriptCreated) await onScriptCreated(created);
          if (created?.id) {
            onChange({ mode: 'script', scriptId: created.id, pipelineId: '', anonymousCode: '' });
          }
        }}
      />
    </Box>
  );
}
