import React, { useRef } from 'react';
import { Box, Chip, Stack, Tooltip, Typography } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import CheckIcon from '@mui/icons-material/Check';
import BlockIcon from '@mui/icons-material/Block';
import ColorizeIcon from '@mui/icons-material/Colorize';
import { useTranslation } from 'react-i18next';
import { MD3_COLOR_THEMES } from '../theme/theme.js';

function hexToRgb(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

/**
 * Derive an accessible MD3 tonal pill palette from any 6-digit hex color in both light and dark modes.
 */
export function buildUserGroupTonalStyle(hex, isDark) {
  const rgb = hexToRgb(hex);
  if (!rgb) return null;
  const { r, g, b } = rgb;
  const mix = (c, target, ratio) => Math.round(c * (1 - ratio) + target * ratio);
  const fg = isDark
    ? `rgb(${mix(r, 255, 0.52)}, ${mix(g, 255, 0.52)}, ${mix(b, 255, 0.52)})`
    : `rgb(${mix(r, 0, 0.34)}, ${mix(g, 0, 0.34)}, ${mix(b, 0, 0.34)})`;
  return {
    backgroundColor: `rgba(${r}, ${g}, ${b}, ${isDark ? 0.22 : 0.14})`,
    borderColor: `rgba(${r}, ${g}, ${b}, ${isDark ? 0.48 : 0.38})`,
    color: fg,
    dotColor: hex,
  };
}

/**
 * Colored MD3 pill badge for a UserGroup (used in UsersPage, UserGroupsPage, and MePage).
 */
export function UserGroupChip({ group, size = 'small', compact = true, sx = {} }) {
  const theme = useTheme();
  const isDark = theme.palette.mode === 'dark';
  const tonal = group?.color ? buildUserGroupTonalStyle(group.color, isDark) : null;

  if (tonal) {
    return (
      <Chip
        size={size}
        variant="outlined"
        label={
          <Stack direction="row" spacing={0.6} alignItems="center">
            <Box
              component="span"
              sx={{
                width: 7,
                height: 7,
                borderRadius: '9999px',
                bgcolor: tonal.dotColor,
                flexShrink: 0,
              }}
            />
            <span>{group.name}</span>
          </Stack>
        }
        sx={{
          ...(compact ? { height: 22, fontSize: 11.5 } : {}),
          bgcolor: tonal.backgroundColor,
          borderColor: tonal.borderColor,
          color: tonal.color,
          fontWeight: 600,
          ...sx,
        }}
      />
    );
  }

  return (
    <Chip
      size={size}
      color={group?.isOwnerGroup ? 'primary' : 'default'}
      variant={group?.isOwnerGroup ? 'filled' : 'outlined'}
      label={group?.name || ''}
      sx={{ ...(compact ? { height: 22, fontSize: 11.5 } : {}), ...sx }}
    />
  );
}

/**
 * MD3 UserGroup color picker combining curated Material 3 preset swatches
 * with a custom interactive color palette input.
 */
export function UserGroupColorPicker({ value = '', onChange, groupName = '' }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const isDark = theme.palette.mode === 'dark';
  const nativeInputRef = useRef(null);

  const presets = MD3_COLOR_THEMES.map((p) => ({
    id: p.id,
    hex: p.swatch.light.toLowerCase(),
    label: t(`settings.colorTheme_${p.id}`),
  }));
  const normalized = String(value || '').trim().toLowerCase();
  const isPreset = presets.some((p) => p.hex === normalized);

  return (
    <Box
      sx={{
        p: 1.75,
        borderRadius: '18px',
        bgcolor: 'var(--sub-surface-low)',
      }}
    >
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.25 }}>
        <Typography variant="body2" fontWeight={500}>
          {t('userGroups.color')}
        </Typography>
        <UserGroupChip
          group={{
            name: groupName?.trim() || t('nav.userGroups'),
            color: normalized,
            isOwnerGroup: false,
          }}
        />
      </Stack>

      <Stack direction="row" spacing={0.85} alignItems="center" flexWrap="wrap" useFlexGap>
        {/* Clear / Default no-color bubble */}
        <Tooltip title={t('userGroups.colorNone')} arrow>
          <Box
            component="button"
            type="button"
            onClick={() => onChange('')}
            sx={{
              width: 28,
              height: 28,
              borderRadius: '9999px',
              border: !normalized ? '2px solid' : '1.5px solid',
              borderColor: !normalized ? 'primary.main' : 'divider',
              bgcolor: 'var(--sub-card-bg)',
              color: 'text.secondary',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'transform 140ms ease',
              '&:hover': { transform: 'scale(1.1)' },
            }}
          >
            <BlockIcon sx={{ fontSize: 15 }} />
          </Box>
        </Tooltip>

        {/* Curated MD3 swatch bubbles */}
        {presets.map((p) => {
          const selected = normalized === p.hex;
          return (
            <Tooltip key={p.id} title={p.label} arrow>
              <Box
                component="button"
                type="button"
                onClick={() => onChange(p.hex)}
                sx={{
                  width: 28,
                  height: 28,
                  borderRadius: '9999px',
                  border: selected ? '2px solid' : '1.5px solid transparent',
                  borderColor: selected ? 'text.primary' : 'transparent',
                  p: '2px',
                  bgcolor: 'transparent',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'transform 140ms ease',
                  '&:hover': { transform: 'scale(1.1)' },
                }}
              >
                <Box
                  sx={{
                    width: '100%',
                    height: '100%',
                    borderRadius: '9999px',
                    bgcolor: p.hex,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {selected && <CheckIcon sx={{ fontSize: 13, color: '#ffffff' }} />}
                </Box>
              </Box>
            </Tooltip>
          );
        })}

        {/* Custom color palette wheel button */}
        <Tooltip title={t('userGroups.colorCustom')} arrow>
          <Box
            component="button"
            type="button"
            onClick={() => nativeInputRef.current?.click()}
            sx={{
              position: 'relative',
              width: 28,
              height: 28,
              borderRadius: '9999px',
              border: normalized && !isPreset ? '2px solid' : '1.5px solid',
              borderColor: normalized && !isPreset ? 'text.primary' : 'divider',
              background:
                normalized && !isPreset
                  ? normalized
                  : 'conic-gradient(#e07a9f, #f5c76e, #2a7253, #0288d1, #6750a4, #e07a9f)',
              color: '#ffffff',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'transform 140ms ease',
              '&:hover': { transform: 'scale(1.1)' },
            }}
          >
            <ColorizeIcon
              sx={{
                fontSize: 14,
                filter: isDark
                  ? 'drop-shadow(0 1px 2px rgba(0,0,0,0.8))'
                  : 'drop-shadow(0 1px 2px rgba(0,0,0,0.5))',
              }}
            />
            <input
              ref={nativeInputRef}
              type="color"
              value={normalized || '#c45882'}
              onChange={(e) => onChange(e.target.value.toLowerCase())}
              style={{
                position: 'absolute',
                opacity: 0,
                width: 1,
                height: 1,
                pointerEvents: 'none',
              }}
            />
          </Box>
        </Tooltip>

        {normalized && (
          <Typography
            variant="caption"
            color="text.secondary"
            sx={{ fontFamily: 'monospace', ml: 0.5 }}
          >
            {normalized.toUpperCase()}
          </Typography>
        )}
      </Stack>
    </Box>
  );
}
