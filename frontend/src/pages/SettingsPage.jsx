import React, { useState, useEffect } from 'react';
import {
  Box,
  Button,
  Chip,
  DialogActions,
  DialogContent,
  Divider,
  IconButton,
  List,
  ListItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import DeleteSweepIcon from '@mui/icons-material/DeleteSweep';
import RefreshIcon from '@mui/icons-material/Refresh';
import SaveIcon from '@mui/icons-material/Save';
import { useTranslation } from 'react-i18next';
import { useApp } from '../context/AppContext.jsx';
import AppDialog from '../components/AppDialog.jsx';
import PlainHint from '../components/PlainHint.jsx';
import DialogHeader from '../components/DialogHeader.jsx';

export default function SettingsPage() {
  const { t } = useTranslation();
  const {
    mode,
    isOwner,
    backends,
    activeBackend,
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
      notify(t('common.cacheRefreshed', { count: res.cleared }), 'success');
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  return (
    <Box sx={{ p: 2.5, bgcolor: 'background.paper', minHeight: '100%' }}>
      <Stack spacing={3} divider={<Divider />}>
        {/* Multi-Backend Manager (supports renaming & editing) */}
        <Box>
          <Typography variant="subtitle1" fontWeight={600} gutterBottom>
            {t('settings.backendsSection')}
          </Typography>
          <PlainHint sx={{ mb: 1.5 }}>{t('connect.backendUrlHint')}</PlainHint>

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ mb: 2, maxWidth: 740 }}>
            <TextField
              label={t('connect.backendNameLabel')}
              size="small"
              autoComplete="off"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              sx={{ width: { sm: 200 } }}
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
              sx={{ whiteSpace: 'nowrap' }}
            >
              {t('settings.addBackend')}
            </Button>
          </Stack>

          <List dense sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1, maxWidth: 740 }}>
            {backends.map((b) => {
              const isActive = mode === 'backend' && activeBackend?.id === b.id;
              return (
                <ListItem
                  key={b.id}
                  divider
                  sx={{ display: 'flex', justifyContent: 'space-between', gap: 1 }}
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
            <ListItem sx={{ display: 'flex', justifyContent: 'space-between' }}>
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

        {/* Backend Remote Script & Resource Cache Control (Administrators only) */}
        {mode === 'backend' && isOwner && (
          <Box>
            <Typography variant="subtitle1" fontWeight={600} gutterBottom>
              {t('settings.cacheSection')}
            </Typography>
            <Button
              size="small"
              variant="outlined"
              startIcon={<RefreshIcon fontSize="small" />}
              onClick={handleRefreshCache}
            >
              {t('common.refreshCache')}
            </Button>
          </Box>
        )}

        {/* Browser Storage Cleanup */}
        <Box>
          <Typography variant="subtitle1" fontWeight={600} gutterBottom>
            {t('settings.storageSection')}
          </Typography>
          <PlainHint sx={{ mb: 1.5 }}>{t('settings.storageDesc')}</PlainHint>
          <Stack direction="row" spacing={1.5} flexWrap="wrap" useFlexGap>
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
      </Stack>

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
