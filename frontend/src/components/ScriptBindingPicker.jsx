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
import { useTranslation } from 'react-i18next';
import CodeEditor from './CodeEditor.jsx';
import ScriptFormDialog, { SCRIPT_TEMPLATES } from './ScriptFormDialog.jsx';

/**
 * Unified Script Binding Picker for Single Nodes (`kind='node'`) and NodeGroups (`kind='node_group'`).
 * - Toggle `enableScript` to enable/disable script attachment.
 * - Toggle `useAnonymousScript`: when ON, hides named script/Pipeline selectors and shows ONLY the
 *   inline anonymous script editor (immediately initialized with a valid template); when OFF, shows
 *   named Script Library / Pipeline pickers.
 */
export default function ScriptBindingPicker({
  kind = 'node_group',
  value = { mode: 'none', scriptId: '', pipelineId: '', anonymousCode: '' },
  onChange,
  scripts = [],
  pipelines = [],
  onScriptCreated,
  title,
}) {
  const { t } = useTranslation();
  const [createOpen, setCreateOpen] = useState(false);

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

  const handleToggleEnabled = (checked) => {
    if (!checked) {
      onChange({ mode: 'none', scriptId: '', pipelineId: '', anonymousCode: '' });
      return;
    }
    // Default to named script/pipeline if available, otherwise anonymous with starter template
    if (matchingScripts.length > 0) {
      onChange({ mode: 'script', scriptId: matchingScripts[0].id, pipelineId: '', anonymousCode: '' });
    } else if (matchingPipelines.length > 0) {
      onChange({ mode: 'pipeline', scriptId: '', pipelineId: matchingPipelines[0].id, anonymousCode: '' });
    } else {
      onChange({
        mode: 'anonymous',
        scriptId: '',
        pipelineId: '',
        anonymousCode: SCRIPT_TEMPLATES[kind] || SCRIPT_TEMPLATES.node_group,
      });
    }
  };

  const handleToggleAnonymous = (checked) => {
    if (checked) {
      const starter =
        binding.anonymousCode && binding.anonymousCode.trim()
          ? binding.anonymousCode
          : SCRIPT_TEMPLATES[kind] || SCRIPT_TEMPLATES.node_group;
      onChange({ mode: 'anonymous', scriptId: '', pipelineId: '', anonymousCode: starter });
    } else {
      onChange({
        mode: 'script',
        scriptId: matchingScripts[0]?.id || '',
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

  return (
    <Box>
      <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1} sx={{ mb: 1 }}>
        <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap">
          <Typography variant="subtitle2" fontWeight={600}>
            {title || (kind === 'node_group' ? t('groups.filterScriptTitle') : t('nodes.nodeScriptTitle'))}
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
                  value={binding.scriptId}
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
                <InputLabel>Pipeline</InputLabel>
                <Select
                  label="Pipeline"
                  value={binding.pipelineId}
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

      {isEnabled && isAnonymous && (
        <Box sx={{ mt: 1 }}>
          <CodeEditor
            value={binding.anonymousCode}
            onChange={(val) => onChange({ ...binding, anonymousCode: val })}
            language="javascript"
            minHeight="120px"
          />
        </Box>
      )}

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
