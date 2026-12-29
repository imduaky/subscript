import React, { useState } from 'react';
import {
  Button,
  IconButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Stack,
  Tooltip,
} from '@mui/material';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import ContentPasteGoIcon from '@mui/icons-material/ContentPasteGo';
import PlaylistAddIcon from '@mui/icons-material/PlaylistAdd';
import AssignmentReturnedOutlinedIcon from '@mui/icons-material/AssignmentReturnedOutlined';
import { useTranslation } from 'react-i18next';
import { useApp } from '../context/AppContext.jsx';
import { copyTextWithToast } from '../utils/uiHelpers.js';

/**
 * Reusable MD3 clipboard action pill:
 * - Always offers one-click Copy for generated or editable text
 * - When `onChange` is provided and `!readOnly`, offers a Paste menu with:
 *   1. Paste & Replace (overwrites entire content)
 *   2. Append to End (appends clipboard content cleanly at the bottom)
 */
export default function ClipboardActions({
  value = '',
  onChange,
  readOnly = false,
  compact = false,
  sx = {},
}) {
  const { t } = useTranslation();
  const { notify } = useApp();
  const [pasteAnchor, setPasteAnchor] = useState(null);

  const canPaste = Boolean(onChange) && !readOnly;

  const handlePaste = async (mode) => {
    setPasteAnchor(null);
    if (!onChange) return;
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
        notify(t('common.pasteFailed'), 'warning');
        return;
      }
      const clip = await navigator.clipboard.readText();
      if (!clip) {
        notify(t('common.clipboardEmpty'), 'info');
        return;
      }
      if (mode === 'append') {
        const current = String(value || '');
        const sep = current.length > 0 && !current.endsWith('\n') ? '\n' : '';
        onChange(`${current}${sep}${clip}`);
      } else {
        onChange(clip);
      }
      notify(t('common.pasted'), 'success');
    } catch {
      notify(t('common.pasteFailed'), 'warning');
    }
  };

  return (
    <>
      <Stack direction="row" spacing={0.5} alignItems="center" sx={sx}>
        {canPaste &&
          (compact ? (
            <Tooltip title={t('common.paste')}>
              <IconButton
                size="small"
                onClick={(e) => setPasteAnchor(e.currentTarget)}
                sx={{ p: 0.55 }}
              >
                <ContentPasteGoIcon sx={{ fontSize: 16 }} />
              </IconButton>
            </Tooltip>
          ) : (
            <Button
              size="small"
              variant="outlined"
              startIcon={<ContentPasteGoIcon fontSize="small" />}
              onClick={(e) => setPasteAnchor(e.currentTarget)}
            >
              {t('common.paste')}
            </Button>
          ))}

        {compact ? (
          <Tooltip title={t('common.copy')}>
            <span>
              <IconButton
                size="small"
                disabled={!value}
                onClick={() => copyTextWithToast(value, notify, t('common.copied'))}
                sx={{ p: 0.55 }}
              >
                <ContentCopyIcon sx={{ fontSize: 15 }} />
              </IconButton>
            </span>
          </Tooltip>
        ) : (
          <Button
            size="small"
            variant="outlined"
            startIcon={<ContentCopyIcon fontSize="small" />}
            disabled={!value}
            onClick={() => copyTextWithToast(value, notify, t('common.copied'))}
          >
            {t('common.copy')}
          </Button>
        )}
      </Stack>

      <Menu
        anchorEl={pasteAnchor}
        open={Boolean(pasteAnchor)}
        onClose={() => setPasteAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      >
        <MenuItem onClick={() => handlePaste('replace')}>
          <ListItemIcon sx={{ minWidth: 30 }}>
            <AssignmentReturnedOutlinedIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText primary={t('common.pasteReplace')} />
        </MenuItem>
        <MenuItem onClick={() => handlePaste('append')}>
          <ListItemIcon sx={{ minWidth: 30 }}>
            <PlaylistAddIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText primary={t('common.pasteAppend')} />
        </MenuItem>
      </Menu>
    </>
  );
}
