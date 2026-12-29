import React from 'react';
import { FormControl, MenuItem, Select } from '@mui/material';
import { useTheme } from '@mui/material/styles';

/**
 * Compact MD3 floating pill filter select for resource toolbars
 * (node protocol type, target platform, pipeline kind, source mode, subscription status, etc.).
 */
export default function TypeFilterSelect({
  value,
  onChange,
  options = [], // [{ value, label }]
  allLabel,
  minWidth = 118,
}) {
  const theme = useTheme();
  const isDark = theme.palette.mode === 'dark';
  const isFiltered = value !== 'all';

  return (
    <FormControl size="small" sx={{ minWidth, flexShrink: 0 }}>
      <Select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        displayEmpty
        sx={{
          borderRadius: '9999px',
          bgcolor: isFiltered
            ? theme.md3.secondaryContainer
            : isDark
              ? theme.md3.surfaceLow
              : theme.md3.surfaceLowest,
          color: isFiltered ? theme.md3.onSecondaryContainer : 'text.primary',
          fontWeight: isFiltered ? 600 : 400,
          boxShadow: isDark
            ? '0 2px 8px rgba(0, 0, 0, 0.2)'
            : '0 2px 10px rgba(15, 23, 42, 0.045)',
          '& .MuiOutlinedInput-notchedOutline': {
            borderColor: 'transparent',
          },
          '&:hover .MuiOutlinedInput-notchedOutline': {
            borderColor: 'divider',
          },
          '& .MuiSelect-select': {
            py: '6.5px',
            pl: '14px',
            pr: '30px !important',
            fontSize: '0.82rem',
          },
        }}
      >
        <MenuItem value="all">{allLabel}</MenuItem>
        {options.map((opt) => (
          <MenuItem key={opt.value} value={opt.value}>
            {opt.label}
          </MenuItem>
        ))}
      </Select>
    </FormControl>
  );
}
