import React from 'react';
import { DialogTitle, IconButton, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';

/**
 * Standard dialog title bar with a single top-right close (x) button.
 * Eliminates redundant Cancel buttons at the bottom of dialogs.
 */
export default function DialogHeader({ title, onClose }) {
  return (
    <DialogTitle
      sx={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        py: 1.5,
        px: 2.5,
      }}
    >
      <Typography variant="h6" component="span">
        {title}
      </Typography>
      <IconButton size="small" onClick={onClose} aria-label="close">
        <CloseIcon fontSize="small" />
      </IconButton>
    </DialogTitle>
  );
}
