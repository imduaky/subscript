import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Button, Collapse, IconButton, Modal, Paper, Stack, Tooltip, Typography } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import CloseIcon from '@mui/icons-material/Close';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import OpenInFullIcon from '@mui/icons-material/OpenInFull';
import { useTranslation } from 'react-i18next';
import '../styles/sidepanel.css';

// Threshold matching side panel column width (~368px): content taller than this auto-compresses with a frosted fade mask
const SIDE_COMPRESS_HEIGHT = 368;
const SIDE_COL_WIDTH = 368;
const SIDE_COL_GAP = 12;
const MIN_MAIN_CARD_WIDTH = 520;

function SideWindowCard({ panel, cardBg, onClosePanel }) {
  const { t } = useTranslation();
  const [collapsed, setCollapsed] = useState(false);
  const [expandedFull, setExpandedFull] = useState(false);
  const [contentHeight, setContentHeight] = useState(0);
  const contentRef = useRef(null);

  const isCodePanel = Boolean(panel.onOpenFullEditor);

  useEffect(() => {
    const el = contentRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const measure = () => {
      setContentHeight(el.scrollHeight || el.getBoundingClientRect().height || 0);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [panel.body, collapsed]);

  const exceedsThreshold = !panel.disableCompress && contentHeight > SIDE_COMPRESS_HEIGHT + 16;
  // Editable code panels can opt into `onOpenFullEditor`; read-only preview panels set `disableCompress` to scroll inline
  const isCompressed = exceedsThreshold && (isCodePanel || !expandedFull);

  return (
    <Paper
      elevation={0}
      className="subscript-side-window"
      sx={{ bgcolor: cardBg, '--sub-panel-bg': cardBg }}
    >
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          px: 2.25,
          py: collapsed ? 1.15 : 1.35,
          cursor: 'pointer',
          userSelect: 'none',
        }}
        onClick={() => setCollapsed((v) => !v)}
      >
        <Typography variant="subtitle2" fontWeight={600} noWrap sx={{ pr: 1 }}>
          {panel.title}
        </Typography>
        <Stack direction="row" spacing={0.25} alignItems="center" onClick={(e) => e.stopPropagation()}>
          {isCodePanel && !collapsed && (
            <Tooltip title={t('common.openInEditor')}>
              <IconButton size="small" onClick={() => panel.onOpenFullEditor()}>
                <OpenInFullIcon sx={{ fontSize: 16 }} />
              </IconButton>
            </Tooltip>
          )}
          <Tooltip title={collapsed ? t('common.expandPanel') : t('common.collapsePanel')}>
            <IconButton size="small" onClick={() => setCollapsed((v) => !v)}>
              {collapsed ? <ExpandMoreIcon fontSize="small" /> : <ExpandLessIcon fontSize="small" />}
            </IconButton>
          </Tooltip>
          <IconButton size="small" onClick={() => onClosePanel?.(panel.id)}>
            <CloseIcon fontSize="small" />
          </IconButton>
        </Stack>
      </Box>

      <Collapse in={!collapsed} timeout={200} unmountOnExit={false}>
        <Box
          sx={{
            position: 'relative',
            maxHeight: isCompressed ? SIDE_COMPRESS_HEIGHT : 'none',
            overflow: 'hidden',
          }}
        >
          <Box
            ref={contentRef}
            sx={{
              px: 2.25,
              pt: 1.25,
              pb: isCompressed ? 7 : 2.25,
            }}
          >
            {panel.body}
          </Box>

          {isCompressed && (
            <>
              <Box className="subscript-side-fade-backdrop" />
              <Box className="subscript-side-fade-action">
                {isCodePanel ? (
                  <Button
                    size="small"
                    variant="contained"
                    startIcon={<OpenInFullIcon sx={{ fontSize: 15 }} />}
                    onClick={() => panel.onOpenFullEditor()}
                    sx={{ boxShadow: '0 4px 14px rgba(0, 0, 0, 0.16)' }}
                  >
                    {t('common.openInEditor')}
                  </Button>
                ) : (
                  <Button
                    size="small"
                    variant="outlined"
                    startIcon={<ExpandMoreIcon fontSize="small" />}
                    onClick={() => setExpandedFull(true)}
                    sx={{
                      bgcolor: cardBg,
                      boxShadow: '0 4px 14px rgba(0, 0, 0, 0.12)',
                      '&:hover': { bgcolor: cardBg },
                    }}
                  >
                    {t('common.expandPanel')}
                  </Button>
                )}
              </Box>
            </>
          )}
        </Box>

        {!isCodePanel && exceedsThreshold && expandedFull && (
          <Box sx={{ display: 'flex', justifyContent: 'center', pb: 1.5 }}>
            <Button
              size="small"
              startIcon={<ExpandLessIcon fontSize="small" />}
              onClick={() => setExpandedFull(false)}
            >
              {t('common.collapsePanel')}
            </Button>
          </Box>
        )}
      </Collapse>
    </Paper>
  );
}

/**
 * Shared floating-side-panel modal shell used by NodeFormDialog and SourceFormDialog.
 * - Desktop (`!isMobile`): places side panels horizontally across multiple left columns when
 *   viewport width allows, smoothly compressing the main dialog card to the right.
 * - Side panel columns use transparent rounded clipping with hidden scrollbars; outside-window
 *   wheel gestures still forward smoothly to any overflowing column.
 * - Each side panel supports header collapse/expand and auto-compresses tall content with a
 *   bottom frosted fade mask (offering "Expand All" for forms or "Open in Editor" for long code).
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
  const theme = useTheme();
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280,
  );
  const colScrollRefs = useRef([]);

  const cardBg =
    theme.palette.mode === 'dark' ? theme.md3.surfaceContainer : theme.md3.surfaceLowest;
  const visiblePanels = useMemo(
    () => (showSidePanels ? panels.filter(Boolean) : []),
    [showSidePanels, panels],
  );
  const hasPanels = !isMobile && visiblePanels.length > 0;
  const mobileActivePanel =
    isMobile && visiblePanels.length > 0 ? visiblePanels[visiblePanels.length - 1] : null;

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Dynamically allocate horizontal side columns when viewport width allows, compressing main card right
  const sideColumns = useMemo(() => {
    if (!hasPanels) return [];
    const availableForSides = Math.max(0, viewportWidth - 48 - MIN_MAIN_CARD_WIDTH);
    const maxCols = Math.max(
      1,
      Math.min(3, Math.floor((availableForSides + SIDE_COL_GAP) / (SIDE_COL_WIDTH + SIDE_COL_GAP))),
    );
    const colCount = Math.min(visiblePanels.length, maxCols);
    const buckets = Array.from({ length: colCount }, () => []);
    visiblePanels.forEach((p, idx) => {
      buckets[idx % colCount].push(p);
    });
    return buckets;
  }, [hasPanels, viewportWidth, visiblePanels]);

  // Forward outside-window mouse wheel / trackpad scrolling to any overflowing side column
  useEffect(() => {
    if (!open || !hasPanels) return undefined;
    const handleOutsideWheel = (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (
        target.closest(
          '.subscript-main-dialog-card, .subscript-side-col-scroll, .MuiDialog-paper, .MuiMenu-paper, .MuiPopover-paper, .MuiAutocomplete-popper',
        )
      ) {
        return;
      }
      const scrollableCols = colScrollRefs.current.filter(
        (el) => el && el.scrollHeight > el.clientHeight + 2,
      );
      if (scrollableCols.length === 0) return;
      const multiplier =
        event.deltaMode === 1 ? 24 : event.deltaMode === 2 ? window.innerHeight : 1;
      const deltaY = event.deltaY * multiplier;
      if (deltaY !== 0) {
        for (const col of scrollableCols) {
          col.scrollTop += deltaY;
        }
        event.preventDefault();
      }
    };
    window.addEventListener('wheel', handleOutsideWheel, { passive: false });
    return () => window.removeEventListener('wheel', handleOutsideWheel);
  }, [open, hasPanels]);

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
      <Box
        className={`subscript-dialog-workspace${hasPanels ? ' has-side-panels' : ''}`}
        tabIndex={-1}
      >
        {hasPanels && (
          <Box className="subscript-side-columns">
            {sideColumns.map((colPanels, colIdx) => (
              <Box key={colIdx} className="subscript-side-col">
                <Box
                  ref={(el) => {
                    colScrollRefs.current[colIdx] = el;
                  }}
                  className="subscript-side-col-scroll"
                >
                  {colPanels.map((panel) => (
                    <SideWindowCard
                      key={panel.id}
                      panel={panel}
                      cardBg={cardBg}
                      onClosePanel={onClosePanel}
                    />
                  ))}
                </Box>
              </Box>
            ))}
          </Box>
        )}

        <Paper
          elevation={10}
          className="subscript-main-dialog-card"
          sx={{
            bgcolor: cardBg,
          }}
        >
          {mobileActivePanel ? (
            <>
              <Box
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 1,
                  px: 1.75,
                  pt: 1.5,
                  pb: 0.75,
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
