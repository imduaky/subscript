import React, { useMemo } from 'react';
import { Box, ButtonBase, Chip, Divider, Grid, Paper, Stack, Typography } from '@mui/material';
import UploadIcon from '@mui/icons-material/Upload';
import HubIcon from '@mui/icons-material/Hub';
import RouterIcon from '@mui/icons-material/Router';
import TuneIcon from '@mui/icons-material/Tune';
import { useTranslation } from 'react-i18next';
import { NODE_TYPE_SPECS, SUPPORTED_NODE_TYPES, NODE_CATEGORIES } from '@subscript/core';

/**
 * Step 1 of Node Creation:
 * Lets the user either pick a protocol type (grouped by Proxy / Endpoint / Strategy)
 * or jump straight into Batch Import from links, Base64, Sing-box JSON, or Mihomo YAML.
 */
export default function NodeTypePicker({ onSelectType, onOpenBatchImport }) {
  const { t } = useTranslation();

  const groupedTypes = useMemo(() => {
    const groups = [
      {
        key: NODE_CATEGORIES.PROXY,
        title: t('nodes.categoryProxy'),
        icon: <HubIcon fontSize="small" color="primary" />,
        types: [],
      },
      {
        key: NODE_CATEGORIES.ENDPOINT,
        title: t('nodes.categoryEndpoint'),
        icon: <RouterIcon fontSize="small" color="primary" />,
        types: [],
      },
      {
        key: NODE_CATEGORIES.GROUP,
        title: t('nodes.categoryGroup'),
        icon: <TuneIcon fontSize="small" color="primary" />,
        types: [],
      },
    ];
    const byCategory = Object.fromEntries(groups.map((g) => [g.key, g]));
    for (const typeKey of SUPPORTED_NODE_TYPES) {
      const spec = NODE_TYPE_SPECS[typeKey];
      const bucket = byCategory[spec?.category] || byCategory[NODE_CATEGORIES.PROXY];
      bucket.types.push({ key: typeKey, label: spec?.label || typeKey });
    }
    return groups.filter((g) => g.types.length > 0);
  }, [t]);

  return (
    <Stack spacing={2.25}>
      <Typography variant="body2" color="text.secondary">
        {t('nodes.chooseTypeDesc')}
      </Typography>

      {onOpenBatchImport && (
        <>
          <Paper
            variant="outlined"
            sx={{
              overflow: 'hidden',
              borderColor: 'primary.main',
              transition: 'background-color 150ms ease, border-color 150ms ease',
              '&:hover': { bgcolor: 'action.hover' },
            }}
          >
            <ButtonBase
              onClick={onOpenBatchImport}
              sx={{
                width: '100%',
                p: 1.75,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'flex-start',
                textAlign: 'left',
                gap: 1.5,
              }}
            >
              <UploadIcon color="primary" />
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="subtitle2" fontWeight={600} color="primary">
                  {t('nodes.batchImportCard')}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {t('nodes.batchImportCardDesc')}
                </Typography>
              </Box>
            </ButtonBase>
          </Paper>
          <Divider />
        </>
      )}

      {groupedTypes.map((group) => (
        <Box key={group.key}>
          <Stack direction="row" spacing={0.75} alignItems="center" sx={{ mb: 1.25 }}>
            {group.icon}
            <Typography variant="caption" fontWeight={600} color="text.secondary">
              {group.title}
            </Typography>
          </Stack>
          <Grid container spacing={1}>
            {group.types.map((item) => (
              <Grid key={item.key} size={{ xs: 6, sm: 4, md: 3 }}>
                <Paper
                  variant="outlined"
                  sx={{
                    overflow: 'hidden',
                    transition: 'border-color 150ms ease, background-color 150ms ease',
                    '&:hover': {
                      borderColor: 'primary.main',
                      bgcolor: 'action.hover',
                    },
                  }}
                >
                  <ButtonBase
                    onClick={() => onSelectType(item.key)}
                    sx={{
                      width: '100%',
                      px: 1.5,
                      py: 1.15,
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      textAlign: 'left',
                    }}
                  >
                    <Typography variant="body2" fontWeight={500} noWrap>
                      {item.label}
                    </Typography>
                    <Chip
                      size="small"
                      label={item.key}
                      sx={{
                        height: 18,
                        fontSize: 10,
                        opacity: 0.7,
                        display: { xs: 'none', sm: 'inline-flex' },
                      }}
                    />
                  </ButtonBase>
                </Paper>
              </Grid>
            ))}
          </Grid>
        </Box>
      ))}
    </Stack>
  );
}
