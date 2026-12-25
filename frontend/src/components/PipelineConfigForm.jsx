import React, { useMemo } from 'react';
import {
  Box,
  Divider,
  FormControlLabel,
  Grid,
  Stack,
  Switch,
  TextField,
  Typography,
  useMediaQuery,
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';
import { resolveLocalizedText } from '../utils/uiHelpers.js';
import FieldHint from './FieldHint.jsx';
import PlainHint from './PlainHint.jsx';

/**
 * Responsive end-user Pipeline configuration form:
 * - Desktop (md+): combines ALL script fields into one unified flat grid without script-name headers;
 *   hovering any field shows:
 *     来自 <ScriptName>
 *     <Description>
 * - Mobile (<md): separates scripts cleanly with section titles and inline captions since mobile has no hover.
 */
export default function PipelineConfigForm({
  scripts = [],
  values = {},
  onChange,
  readOnly = false,
}) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));

  const scriptsWithFields = useMemo(
    () =>
      (scripts || []).filter(
        (s) => s.enabled !== false && Object.keys(s.configureSchema || {}).length > 0,
      ),
    [scripts],
  );

  if (scriptsWithFields.length === 0) {
    return <PlainHint>{t('subscriptions.noConfigureFields')}</PlainHint>;
  }

  const renderField = (script, key, def) => {
    const val = values?.[script.id]?.[key] ?? def.defaultValue;
    const label = resolveLocalizedText(def.name, i18n.language) || key;
    const desc = resolveLocalizedText(def.description, i18n.language);
    const rcHint = def.requestControl?.enabled
      ? `[HTTP ${def.requestControl.query ? `?${def.requestControl.query}=` : def.requestControl.header}]`
      : '';
    const fullDesc = [desc, rcHint].filter(Boolean).join('\n');
    const sourceTitle = t('subscriptions.fromScript', { name: script.name });

    const handleChange = (nextVal) => {
      if (readOnly || !onChange) return;
      onChange(script.id, key, nextVal);
    };

    if (def.type === 'boolean') {
      return (
        <Grid key={`${script.id}-${key}`} size={{ xs: 12, sm: 6 }}>
          <FieldHint
            label={label}
            sourceTitle={!isMobile ? sourceTitle : ''}
            description={fullDesc}
          >
            <FormControlLabel
              control={
                <Switch
                  size="small"
                  checked={Boolean(val)}
                  disabled={readOnly}
                  onChange={(e) => handleChange(e.target.checked)}
                />
              }
              label={label}
            />
          </FieldHint>
        </Grid>
      );
    }

    return (
      <Grid key={`${script.id}-${key}`} size={{ xs: 12, sm: 6 }}>
        <FieldHint
          label={label}
          sourceTitle={!isMobile ? sourceTitle : ''}
          description={fullDesc}
        >
          <TextField
            size="small"
            fullWidth
            autoComplete="off"
            disabled={readOnly}
            type={def.type === 'number' ? 'number' : 'text'}
            label={label}
            value={val ?? ''}
            onChange={(e) =>
              handleChange(def.type === 'number' ? Number(e.target.value) : e.target.value)
            }
          />
        </FieldHint>
      </Grid>
    );
  };

  // Mobile: keep scripts clearly separated with visible script headers
  if (isMobile) {
    return (
      <Stack spacing={2} divider={<Divider />}>
        {scriptsWithFields.map((script) => (
          <Box key={script.id}>
            <Typography
              variant="caption"
              color="primary"
              fontWeight={600}
              sx={{ mb: 1, display: 'block' }}
            >
              {script.name}
            </Typography>
            <Grid container spacing={1.5}>
              {Object.entries(script.configureSchema || {}).map(([key, def]) =>
                renderField(script, key, def),
              )}
            </Grid>
          </Box>
        ))}
      </Stack>
    );
  }

  // Desktop: flat unified grid; script provenance + description appear on hover
  return (
    <Grid container spacing={1.5}>
      {scriptsWithFields.flatMap((script) =>
        Object.entries(script.configureSchema || {}).map(([key, def]) =>
          renderField(script, key, def),
        ),
      )}
    </Grid>
  );
}
