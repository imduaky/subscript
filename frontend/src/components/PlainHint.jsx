import React from 'react';
import { Box, Typography } from '@mui/material';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import WarningAmberOutlinedIcon from '@mui/icons-material/WarningAmberOutlined';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline';

/**
 * Minimal borderless inline hint without heavy outlined boxes.
 */
export default function PlainHint({ severity = 'info', children, sx = {} }) {
  const color =
    severity === 'error'
      ? 'error.main'
      : severity === 'warning'
        ? 'warning.main'
        : 'text.secondary';

  const Icon =
    severity === 'error'
      ? ErrorOutlineIcon
      : severity === 'warning'
        ? WarningAmberOutlinedIcon
        : InfoOutlinedIcon;

  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: 0.75,
        color,
        py: 0.5,
        ...sx,
      }}
    >
      <Icon sx={{ fontSize: 16, mt: '2px', flexShrink: 0, opacity: 0.85 }} />
      <Typography variant="body2" sx={{ color: 'inherit', lineHeight: 1.5 }}>
        {children}
      </Typography>
    </Box>
  );
}
