import React, { useState, useEffect } from 'react';
import {
  Box,
  Button,
  ButtonBase,
  Chip,
  DialogActions,
  DialogContent,
  IconButton,
  List,
  ListItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import DeleteSweepIcon from '@mui/icons-material/DeleteSweep';
import RefreshIcon from '@mui/icons-material/Refresh';
import SaveIcon from '@mui/icons-material/Save';
import DarkModeIcon from '@mui/icons-material/DarkMode';
import LightModeIcon from '@mui/icons-material/LightMode';
import SettingsBrightnessIcon from '@mui/icons-material/SettingsBrightness';
import CheckIcon from '@mui/icons-material/Check';
import MenuBookOutlinedIcon from '@mui/icons-material/MenuBookOutlined';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import { useTranslation } from 'react-i18next';
import { useApp } from '../context/AppContext.jsx';
import { MD3_COLOR_THEMES } from '../theme/theme.js';
import AppDialog from '../components/AppDialog.jsx';
import PlainHint from '../components/PlainHint.jsx';
import DialogHeader from '../components/DialogHeader.jsx';

export default function SettingsPage() {
  const { t } = useTranslation();
  const theme = useTheme();
  const {
    mode,
    isOwner,
    backends,
    activeBackend,
    themePref,
    resolvedThemeMode,
    colorTheme,
    setThemeMode,
    setColorTheme,
    addOrConnectBackend,
    selectBackendById,
    updateBackendById,
    removeBackendById,
    switchToLocalMode,
    clearLocalStorageData,
    clearIndexedDbData,
    request,
    setToolbarContent,
    notify,
  } = useApp();

  const [nameInput, setNameInput] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [busy, setBusy] = useState(false);

  // Edit existing backend name/url dialog (separate open boolean avoids exit flash)
  const [editOpen, setEditOpen] = useState(false);
  const [editingBackend, setEditingBackend] = useState(null);
  const [editName, setEditName] = useState('');
  const [editUrl, setEditUrl] = useState('');

  useEffect(() => {
    setToolbarContent(
      <Stack direction="row" spacing={1} alignItems="center" sx={{ width: '100%' }}>
        <Typography variant="subtitle2" fontWeight={600}>
          {t('settings.title')}
        </Typography>
      </Stack>,
    );
    return () => setToolbarContent(null);
  }, [setToolbarContent, t]);

  const handleAddBackend = async () => {
    const trimmed = urlInput.trim();
    if (!trimmed) {
      notify(t('connect.backendUrlRequired'), 'error');
      return;
    }
    setBusy(true);
    try {
      await addOrConnectBackend({ name: nameInput, url: trimmed });
      setNameInput('');
      setUrlInput('');
      notify(t('common.connected'), 'success');
    } catch (err) {
      notify(`${t('connect.connectionFailed')}: ${err.message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRefreshCache = async () => {
    try {
      const res = await request('/api/cache/refresh', { method: 'POST', body: {} });
      try {
        sessionStorage.setItem(
          'subscript_post_reload_toast',
          JSON.stringify({
            message: t('common.cacheRefreshed', { count: res.cleared }),
            severity: 'success',
          }),
        );
      } catch {
        // ignore storage errors
      }
      window.location.reload();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const themeModes = [
    { id: 'system', label: t('settings.themeSystem'), icon: <SettingsBrightnessIcon fontSize="small" /> },
    { id: 'light', label: t('settings.themeLight'), icon: <LightModeIcon fontSize="small" /> },
    { id: 'dark', label: t('settings.themeDark'), icon: <DarkModeIcon fontSize="small" /> },
  ];

  const bubbleCardSx = {
    p: 3,
    borderRadius: '26px',
    bgcolor: 'var(--sub-card-bg)',
    boxShadow: 'var(--sub-card-shadow)',
    minWidth: 0,
  };

  return (
    <Box sx={{ width: '100%', maxWidth: 1380, mx: 'auto', py: 0.5, pb: 2 }}>
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', lg: 'repeat(2, minmax(0, 1fr))' },
          gap: 2.25,
          alignItems: 'start',
        }}
      >
        {/* Appearance Mode & MD3 Color Theme Presets Bubble */}
        <Box sx={bubbleCardSx}>
          <Typography variant="subtitle1" fontWeight={600} gutterBottom>
            {t('settings.appearanceSection')}
          </Typography>
          <Stack spacing={2} sx={{ mt: 1.25 }}>
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
              {themeModes.map((opt) => (
                <Button
                  key={opt.id}
                  size="small"
                  variant={themePref === opt.id ? 'contained' : 'outlined'}
                  startIcon={opt.icon}
                  onClick={() => setThemeMode(opt.id)}
                >
                  {opt.label}
                </Button>
              ))}
            </Stack>

            <Box>
              <Typography variant="caption" color="text.secondary" fontWeight={600} sx={{ display: 'block', mb: 1 }}>
                {t('settings.colorThemeLabel')}
              </Typography>
              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                {MD3_COLOR_THEMES.map((preset) => {
                  const selected = colorTheme === preset.id;
                  const mainSwatch =
                    resolvedThemeMode === 'dark' ? preset.swatch.dark : preset.swatch.light;
                  return (
                    <ButtonBase
                      key={preset.id}
                      onClick={() => setColorTheme(preset.id)}
                      sx={{
                        borderRadius: '9999px',
                        px: 1.5,
                        py: 0.75,
                        gap: 1,
                        border: '1.5px solid',
                        borderColor: selected ? 'primary.main' : 'transparent',
                        bgcolor: selected ? theme.md3.secondaryContainer : theme.md3.surfaceLow,
                        color: selected ? theme.md3.onSecondaryContainer : 'text.primary',
                        transition:
                          'background-color 160ms ease, border-color 160ms ease, transform 120ms ease',
                        '&:hover': {
                          bgcolor: selected ? theme.md3.secondaryContainer : theme.md3.surfaceContainer,
                        },
                        '&:active': {
                          transform: 'scale(0.97)',
                        },
                      }}
                    >
                      <Box
                        sx={{
                          width: 22,
                          height: 22,
                          borderRadius: '9999px',
                          bgcolor: mainSwatch,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        {selected && (
                          <CheckIcon
                            sx={{
                              fontSize: 14,
                              color: resolvedThemeMode === 'dark' ? '#111418' : '#ffffff',
                            }}
                          />
                        )}
                      </Box>
                      <Typography variant="body2" fontWeight={selected ? 600 : 500}>
                        {t(`settings.colorTheme_${preset.id}`)}
                      </Typography>
                    </ButtonBase>
                  );
                })}
              </Stack>
            </Box>
          </Stack>
        </Box>

        {/* Multi-Backend Manager Bubble */}
        <Box sx={bubbleCardSx}>
          <Typography variant="subtitle1" fontWeight={600} gutterBottom>
            {t('settings.backendsSection')}
          </Typography>
          <PlainHint sx={{ mb: 1.5 }}>{t('connect.backendUrlHint')}</PlainHint>

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ mb: 2 }}>
            <TextField
              label={t('connect.backendNameLabel')}
              size="small"
              autoComplete="off"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              sx={{ width: { sm: 165 } }}
            />
            <TextField
              label={t('connect.backendUrlLabel')}
              size="small"
              required
              autoComplete="off"
              fullWidth
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
            />
            <Button
              variant="contained"
              startIcon={<AddIcon />}
              disabled={busy}
              onClick={handleAddBackend}
              sx={{ whiteSpace: 'nowrap', flexShrink: 0 }}
            >
              {t('settings.addBackend')}
            </Button>
          </Stack>

          <List
            dense
            sx={{
              borderRadius: '20px',
              overflow: 'hidden',
              bgcolor: theme.md3.surfaceLow,
              p: 0.75,
            }}
          >
            {backends.map((b) => {
              const isActive = mode === 'backend' && activeBackend?.id === b.id;
              return (
                <ListItem
                  key={b.id}
                  sx={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: 1,
                    borderRadius: '14px',
                    mb: 0.5,
                    bgcolor: isActive ? `rgba(${theme.md3.primaryRgb}, 0.08)` : 'transparent',
                  }}
                >
                  <Box sx={{ minWidth: 0 }}>
                    <Stack direction="row" spacing={1} alignItems="center">
                      <Typography variant="body2" fontWeight={600} noWrap>
                        {b.name}
                      </Typography>
                      {isActive && <Chip size="small" color="primary" label={t('common.activeTag')} sx={{ height: 19, fontSize: 10.5 }} />}
                    </Stack>
                    <Typography variant="caption" color="text.secondary" noWrap>
                      {b.url}
                    </Typography>
                  </Box>
                  <Stack direction="row" spacing={0.5} alignItems="center">
                    {!isActive && (
                      <Button
                        size="small"
                        onClick={async () => {
                          try {
                            await selectBackendById(b.id);
                          } catch (err) {
                            notify(err.message, 'error');
                          }
                        }}
                      >
                        {t('connect.connectBtn')}
                      </Button>
                    )}
                    <IconButton
                      size="small"
                      onClick={() => {
                        setEditingBackend(b);
                        setEditName(b.name);
                        setEditUrl(b.url);
                        setEditOpen(true);
                      }}
                    >
                      <EditIcon fontSize="small" />
                    </IconButton>
                    <IconButton size="small" color="error" onClick={() => removeBackendById(b.id)}>
                      <DeleteIcon fontSize="small" />
                    </IconButton>
                  </Stack>
                </ListItem>
              );
            })}
            <ListItem
              sx={{
                display: 'flex',
                justifyContent: 'space-between',
                borderRadius: '14px',
                bgcolor: mode === 'local' ? `rgba(${theme.md3.primaryRgb}, 0.08)` : 'transparent',
              }}
            >
              <Stack direction="row" spacing={1} alignItems="center">
                <Typography variant="body2" fontWeight={500}>
                  {t('app.modeLocal')}
                </Typography>
                {mode === 'local' && <Chip size="small" color="primary" label={t('common.activeTag')} sx={{ height: 19, fontSize: 10.5 }} />}
              </Stack>
              {mode !== 'local' && (
                <Button size="small" onClick={switchToLocalMode}>
                  {t('settings.switchToLocal')}
                </Button>
              )}
            </ListItem>
          </List>
        </Box>

        {/* Browser Storage Cleanup Bubble */}
        <Box sx={bubbleCardSx}>
          <Typography variant="subtitle1" fontWeight={600} gutterBottom>
            {t('settings.storageSection')}
          </Typography>
          <PlainHint sx={{ mb: 1.75 }}>{t('settings.storageDesc')}</PlainHint>
          <Stack direction="row" spacing={1.25} flexWrap="wrap" useFlexGap>
            <Button
              size="small"
              variant="outlined"
              onClick={() => {
                clearLocalStorageData();
                notify(t('settings.cleared'), 'info');
              }}
            >
              {t('settings.clearLocalStorage')}
            </Button>
            <Button
              size="small"
              variant="outlined"
              onClick={async () => {
                await clearIndexedDbData();
                notify(t('settings.cleared'), 'info');
              }}
            >
              {t('settings.clearIndexedDb')}
            </Button>
            <Button
              size="small"
              variant="contained"
              color="error"
              startIcon={<DeleteSweepIcon fontSize="small" />}
              onClick={async () => {
                await clearIndexedDbData();
                clearLocalStorageData();
                notify(t('settings.cleared'), 'info');
              }}
            >
              {t('settings.clearAll')}
            </Button>
          </Stack>
        </Box>

        {/* Backend Remote Script & Resource Cache Control Bubble (Administrators only) */}
        {mode === 'backend' && isOwner && (
          <Box sx={bubbleCardSx}>
            <Typography variant="subtitle1" fontWeight={600} gutterBottom>
              {t('settings.cacheSection')}
            </Typography>
            <Box sx={{ mt: 1.5 }}>
              <Button
                size="small"
                variant="outlined"
                startIcon={<RefreshIcon fontSize="small" />}
                onClick={handleRefreshCache}
              >
                {t('common.refreshCache')}
              </Button>
            </Box>
          </Box>
        )}

        {/* Documentation & Project Links Bubble */}
        <Box sx={bubbleCardSx}>
          <Typography variant="subtitle1" fontWeight={600} gutterBottom>
            {t('settings.linksSection')}
          </Typography>
          <PlainHint sx={{ mb: 1.75 }}>{t('settings.linksDesc')}</PlainHint>
          <Stack direction="row" spacing={1.25} flexWrap="wrap" useFlexGap>
            <Button
              size="small"
              variant="outlined"
              component="a"
              href="https://sub-docs.duaky.com"
              target="_blank"
              rel="noopener noreferrer"
              startIcon={<MenuBookOutlinedIcon fontSize="small" />}
              endIcon={<OpenInNewIcon sx={{ fontSize: 14 }} />}
            >
              {t('common.docs')}
            </Button>
            <Button
              size="small"
              variant="outlined"
              component="a"
              href="https://github.com/imduaky/subscript"
              target="_blank"
              rel="noopener noreferrer"
              endIcon={<OpenInNewIcon sx={{ fontSize: 14 }} />}
            >
              {t('common.githubRepo')}
            </Button>
          </Stack>
        </Box>
      </Box>

      {/* Edit Backend Name / URL Dialog */}
      <AppDialog open={editOpen} onClose={() => setEditOpen(false)} maxWidth="xs" fullWidth>
        <DialogHeader title={t('common.edit')} onClose={() => setEditOpen(false)} />
        <DialogContent dividers>
          <Stack spacing={2} sx={{ pt: 0.5 }}>
            <TextField
              label={t('connect.backendNameLabel')}
              size="small"
              fullWidth
              autoComplete="off"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
            />
            <TextField
              label={t('connect.backendUrlLabel')}
              size="small"
              fullWidth
              required
              autoComplete="off"
              value={editUrl}
              onChange={(e) => setEditUrl(e.target.value)}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button
            variant="contained"
            startIcon={<SaveIcon />}
            disabled={!editUrl.trim()}
            onClick={() => {
              if (editingBackend) updateBackendById(editingBackend.id, { name: editName, url: editUrl });
              setEditOpen(false);
              notify(t('common.saved'), 'success');
            }}
          >
            {t('common.save')}
          </Button>
        </DialogActions>
      </AppDialog>
    </Box>
  );
}
