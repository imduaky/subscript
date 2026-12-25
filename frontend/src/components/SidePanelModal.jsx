import React from 'react';
import { Box, IconButton, Modal, Paper, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import '../styles/sidepanel.css';

/**
 * Shared floating-side-panel modal shell used by NodeFormDialog and SourceFormDialog.
 * - Desktop (`!isMobile`): renders floating side panel windows stacked to the left of the main card.
 * - Mobile (`isMobile`): switches the main card into a full-screen sub-page for the top-most open panel.
 * - Strictly disables backdrop-click and Escape dismissal (closes only via explicit header close / save).
 */
export default function SidePanelModal({
  open,
  onClose,
  isMobile = false,
  panels = [],
  onClosePanel,
  showSidePanels = true,
  children,
}) {
  const visiblePanels = showSidePanels ? panels.filter(Boolean) : [];
  const mobileActivePanel =
    isMobile && visiblePanels.length > 0 ? visiblePanels[visiblePanels.length - 1] : null;

  return (
    <Modal
      open={open}
      disableAutoFocus
      disableRestoreFocus
      disableEscapeKeyDown
      onClose={(_, reason) => {
        if (reason === 'backdropClick' || reason === 'escapeKeyDown') return;
        onClose();
      }}
      sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}
    >
      <Box className="subscript-dialog-workspace" tabIndex={-1}>
        {!isMobile && showSidePanels && (
          <Box className={`subscript-side-stack ${visiblePanels.length > 0 ? 'has-panels' : ''}`}>
            {visiblePanels.map((panel) => (
              <Paper key={panel.id} elevation={10} className="subscript-side-window">
                <Box
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    px: 2,
                    py: 1,
                    borderBottom: '1px solid',
                    borderColor: 'divider',
                  }}
                >
                  <Typography variant="subtitle2" fontWeight={600}>
                    {panel.title}
                  </Typography>
                  <IconButton size="small" onClick={() => onClosePanel?.(panel.id)}>
                    <CloseIcon fontSize="small" />
                  </IconButton>
                </Box>
                <Box sx={{ p: 2, overflowY: 'auto', maxHeight: panel.maxHeight || '60vh' }}>
                  {panel.body}
                </Box>
              </Paper>
            ))}
          </Box>
        )}

        <Paper elevation={12} className="subscript-main-dialog-card">
          {mobileActivePanel ? (
            <>
              <Box
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 1,
                  px: 1.5,
                  py: 1.25,
                  borderBottom: '1px solid',
                  borderColor: 'divider',
                }}
              >
                <IconButton size="small" onClick={() => onClosePanel?.(mobileActivePanel.id)}>
                  <ArrowBackIcon fontSize="small" />
                </IconButton>
                <Typography variant="subtitle1" fontWeight={600}>
                  {mobileActivePanel.title}
                </Typography>
              </Box>
              <Box sx={{ p: 2, overflowY: 'auto', flex: 1 }}>{mobileActivePanel.body}</Box>
            </>
          ) : (
            children
          )}
        </Paper>
      </Box>
    </Modal>
  );
}
