import React, { useState } from 'react';
import { Box, Button, IconButton, InputAdornment, Stack, TextField, Tooltip } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import DeleteIcon from '@mui/icons-material/Delete';
import SearchIcon from '@mui/icons-material/Search';
import CloseIcon from '@mui/icons-material/Close';
import GridViewRoundedIcon from '@mui/icons-material/GridViewRounded';
import TableRowsRoundedIcon from '@mui/icons-material/TableRowsRounded';
import { useTranslation } from 'react-i18next';
import { useApp } from '../context/AppContext.jsx';
import { NO_PM_SLOT_PROPS } from '../utils/uiHelpers.js';

/**
 * Reusable resource page toolbar with:
 * - MD3 pill search bar that smoothly expands rightward into available empty space on focus
 *   without covering or obscuring the filters, view switcher, or action buttons
 * - Optional left filter controls, batch-delete action, bubble/table view switcher, and right actions
 */
export default function TableToolbar({
  search,
  onSearchChange,
  searchWidth = { xs: 165, sm: 270 },
  leftExtra = null,
  selectedCount = 0,
  onBatchDelete = null,
  selectionExtra = null,
  children = null,
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { viewMode, setViewMode } = useApp();
  const isDark = theme.palette.mode === 'dark';
  const [searchFocused, setSearchFocused] = useState(false);

  return (
    <Stack
      direction="row"
      spacing={1}
      alignItems="center"
      sx={{ width: '100%', minWidth: 0, overflowX: 'auto', py: 0.25 }}
    >
      {/* Search pill smoothly expands rightward into the empty middle gap when focused */}
      <Box
        sx={{
          flexGrow: searchFocused ? 1 : 0,
          flexShrink: 1,
          flexBasis: searchWidth,
          minWidth: searchFocused ? { xs: 185, sm: 240 } : searchWidth,
          maxWidth: searchFocused ? '100%' : searchWidth,
          transition:
            'flex-grow 260ms cubic-bezier(0.2, 0, 0, 1), max-width 260ms cubic-bezier(0.2, 0, 0, 1), min-width 220ms ease',
        }}
      >
        <TextField
          size="small"
          fullWidth
          placeholder={t('common.search')}
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          onFocus={() => setSearchFocused(true)}
          onBlur={() => setSearchFocused(false)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.currentTarget.blur();
            }
          }}
          autoComplete="off"
          slotProps={{
            ...NO_PM_SLOT_PROPS,
            input: {
              startAdornment: (
                <InputAdornment position="start" sx={{ ml: 0.25, mr: 0.25 }}>
                  <SearchIcon
                    sx={{
                      fontSize: 18,
                      color: searchFocused ? 'primary.main' : 'text.secondary',
                      opacity: searchFocused ? 1 : 0.8,
                      transition: 'color 180ms ease',
                    }}
                  />
                </InputAdornment>
              ),
              endAdornment: search ? (
                <InputAdornment position="end">
                  <IconButton
                    size="small"
                    edge="end"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => onSearchChange('')}
                    sx={{ p: 0.35 }}
                  >
                    <CloseIcon sx={{ fontSize: 15 }} />
                  </IconButton>
                </InputAdornment>
              ) : null,
            },
          }}
          sx={{
            '& .MuiOutlinedInput-root': {
              borderRadius: '9999px',
              bgcolor: searchFocused
                ? isDark
                  ? theme.md3.surfaceHigh
                  : theme.md3.surfaceLowest
                : isDark
                  ? theme.md3.surfaceLow
                  : theme.md3.surfaceLowest,
              boxShadow: searchFocused
                ? isDark
                  ? '0 4px 18px rgba(0, 0, 0, 0.35)'
                  : '0 4px 18px rgba(15, 23, 42, 0.09)'
                : isDark
                  ? '0 2px 8px rgba(0, 0, 0, 0.2)'
                  : '0 2px 10px rgba(15, 23, 42, 0.045)',
              pl: 1.25,
              pr: 1,
              transition: 'background-color 180ms ease, box-shadow 220ms ease',
              '& .MuiOutlinedInput-notchedOutline': {
                borderColor: 'transparent',
              },
              '&:hover': {
                bgcolor: isDark ? theme.md3.surfaceHigh : theme.md3.surfaceLowest,
              },
              '&:hover .MuiOutlinedInput-notchedOutline': {
                borderColor: 'divider',
              },
              '&.Mui-focused .MuiOutlinedInput-notchedOutline': {
                borderColor: 'primary.main',
                borderWidth: 1.5,
              },
            },
            '& .MuiOutlinedInput-inputSizeSmall': {
              py: '6.5px',
              px: '4px',
            },
          }}
        />
      </Box>

      {leftExtra}

      {/* Middle gap collapses smoothly when search expands, keeping all right controls visible */}
      <Box
        sx={{
          flexGrow: searchFocused ? 0 : 1,
          minWidth: 0,
          transition: 'flex-grow 260ms cubic-bezier(0.2, 0, 0, 1)',
        }}
      />

      {selectedCount > 0 && (
        <>
          {selectionExtra}
          {onBatchDelete && (
            <Button
              size="small"
              color="error"
              variant="outlined"
              startIcon={<DeleteIcon fontSize="small" />}
              onClick={onBatchDelete}
              sx={{ whiteSpace: 'nowrap', flexShrink: 0 }}
            >
              {t('common.batchDelete')} ({selectedCount})
            </Button>
          )}
        </>
      )}

      {/* MD3 Pill View Switcher: Bubble Grid <-> Floating Island Table */}
      <Stack
        direction="row"
        spacing={0.25}
        sx={{
          p: '3px',
          borderRadius: '9999px',
          bgcolor: isDark ? theme.md3.surfaceLow : theme.md3.surfaceLowest,
          boxShadow: isDark
            ? '0 2px 8px rgba(0, 0, 0, 0.2)'
            : '0 2px 10px rgba(15, 23, 42, 0.045)',
          flexShrink: 0,
        }}
      >
        <Tooltip title={t('common.viewBubble')}>
          <IconButton
            size="small"
            onClick={() => setViewMode('bubble')}
            sx={{
              p: 0.55,
              bgcolor: viewMode === 'bubble' ? theme.md3.secondaryContainer : 'transparent',
              color: viewMode === 'bubble' ? theme.md3.onSecondaryContainer : 'text.secondary',
              '&:hover': {
                bgcolor: viewMode === 'bubble' ? theme.md3.secondaryContainer : 'action.hover',
              },
            }}
          >
            <GridViewRoundedIcon sx={{ fontSize: 17 }} />
          </IconButton>
        </Tooltip>
        <Tooltip title={t('common.viewTable')}>
          <IconButton
            size="small"
            onClick={() => setViewMode('table')}
            sx={{
              p: 0.55,
              bgcolor: viewMode === 'table' ? theme.md3.secondaryContainer : 'transparent',
              color: viewMode === 'table' ? theme.md3.onSecondaryContainer : 'text.secondary',
              '&:hover': {
                bgcolor: viewMode === 'table' ? theme.md3.secondaryContainer : 'action.hover',
              },
            }}
          >
            <TableRowsRoundedIcon sx={{ fontSize: 17 }} />
          </IconButton>
        </Tooltip>
      </Stack>

      {children}
    </Stack>
  );
}
