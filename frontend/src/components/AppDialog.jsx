import React from 'react';
import { Dialog } from '@mui/material';

/**
 * Standard SubScript dialog wrapper.
 * - Disables backdrop-click and Escape-key dismissal so users only close via top-right (x) or explicit buttons.
 * - Disables Modal auto-focus on the outer container to prevent browser `:focus-visible` blue outline
 *   from flashing around the dialog/viewport on first open after page refresh.
 */
export default function AppDialog({ onClose, ...rest }) {
  const handleClose = (event, reason) => {
    if (reason === 'backdropClick' || reason === 'escapeKeyDown') return;
    if (onClose) onClose(event, reason);
  };

  return (
    <Dialog
      {...rest}
      disableAutoFocus
      disableRestoreFocus
      disableEscapeKeyDown
      onClose={handleClose}
    />
  );
}
