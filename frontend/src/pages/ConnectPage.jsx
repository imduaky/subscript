import React, { useState } from 'react';
import {
  Box,
  Button,
  Card,
  CardContent,
  DialogActions,
  DialogContent,
  Divider,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import StorageIcon from '@mui/icons-material/Storage';
import CloudQueueIcon from '@mui/icons-material/CloudQueue';
import MenuBookOutlinedIcon from '@mui/icons-material/MenuBookOutlined';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import { useTranslation } from 'react-i18next';
import { useApp } from '../context/AppContext.jsx';
import AppDialog from '../components/AppDialog.jsx';
import PlainHint from '../components/PlainHint.jsx';
import DialogHeader from '../components/DialogHeader.jsx';

export default function ConnectPage() {
  const { t } = useTranslation();
  const theme = useTheme();
  const {
    mode,
    backendUrl,
    backendHealth,
    addOrConnectBackend,
    switchToLocalMode,
    setAuthenticated,
    request,
    notify,
  } = useApp();

  const [tab, setTab] = useState(0);
  const [nameInput, setNameInput] = useState('');
  const [urlInput, setUrlInput] = useState(backendUrl || '');
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState('');

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submittingAuth, setSubmittingAuth] = useState(false);

  // Emergency Owner password reset via SUBSCRIPT_RESET_ROOT_PASSWORD
  const [resetRootOpen, setResetRootOpen] = useState(false);
  const [resetToken, setResetToken] = useState('');
  const [newRootPassword, setNewRootPassword] = useState('');
  const [resetErr, setResetErr] = useState('');

  const showAuthCard = mode === 'backend' && backendHealth;
  const needsSetup = showAuthCard && !backendHealth.initialized;
  const canResetRoot = showAuthCard && !needsSetup && Boolean(backendHealth.rootResetEnabled);

  const handleConnect = async (e) => {
    e.preventDefault();
    const trimmed = urlInput.trim();
    if (!trimmed) {
      setError(t('connect.backendUrlRequired'));
      return;
    }
    setError('');
    setConnecting(true);
    try {
      await addOrConnectBackend({ name: nameInput, url: trimmed });
      notify(t('common.connected'), 'success');
    } catch (err) {
      setError(`${t('connect.connectionFailed')}: ${err.message}`);
    } finally {
      setConnecting(false);
    }
  };

  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmittingAuth(true);
    try {
      const endpoint = needsSetup ? '/api/auth/setup' : '/api/auth/login';
      const data = await request(endpoint, {
        method: 'POST',
        body: { username, password },
        token: '',
      });
      setAuthenticated(data.user, data.token);
      notify(`${data.user.username}`, 'success');
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmittingAuth(false);
    }
  };

  const handleResetRootSubmit = async (e) => {
    e.preventDefault();
    setResetErr('');
    try {
      const data = await request('/api/auth/reset-root-password', {
        method: 'POST',
        body: { resetToken, newPassword: newRootPassword },
        token: '',
      });
      setResetRootOpen(false);
      setAuthenticated(data.user, data.token);
      notify(t('auth.resetRootSuccess'), 'success');
    } catch (err) {
      setResetErr(err.message);
    }
  };

  return (
    <Box
      sx={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        p: 2,
      }}
    >
      <Card
        elevation={0}
        className="subscript-fade-in"
        sx={{
          maxWidth: 460,
          width: '100%',
          borderRadius: '28px',
          bgcolor:
            theme.palette.mode === 'dark' ? theme.md3.surfaceContainer : theme.md3.surfaceLowest,
          boxShadow:
            theme.palette.mode === 'dark'
              ? '0 12px 32px rgba(0, 0, 0, 0.36)'
              : '0 10px 30px rgba(15, 23, 42, 0.08)',
        }}
      >
        <CardContent sx={{ p: 3.25 }}>
          <Typography variant="h5" color="primary" gutterBottom>
            {t('app.title')}
          </Typography>
          {(!showAuthCard || needsSetup) && (
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              {needsSetup ? t('auth.setupSubtitle') : t('connect.description')}
            </Typography>
          )}

          {error && <PlainHint severity="error" sx={{ mb: 1.5 }}>{error}</PlainHint>}

          {showAuthCard ? (
            <form onSubmit={handleAuthSubmit}>
              <Stack spacing={2}>
                <Typography variant="subtitle1" fontWeight={600}>
                  {needsSetup ? t('auth.setupTitle') : t('auth.loginTitle')}
                </Typography>
                <TextField
                  label={t('auth.username')}
                  fullWidth
                  size="small"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                />
                <TextField
                  label={t('auth.password')}
                  type="password"
                  fullWidth
                  size="small"
                  required
                  autoComplete={needsSetup ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <Button type="submit" variant="contained" disabled={submittingAuth} fullWidth>
                  {needsSetup ? t('auth.setupBtn') : t('auth.loginBtn')}
                </Button>

                {canResetRoot && (
                  <Button
                    size="small"
                    color="warning"
                    onClick={() => {
                      setResetErr('');
                      setResetToken('');
                      setNewRootPassword('');
                      setResetRootOpen(true);
                    }}
                  >
                    {t('auth.resetRootBtn')}
                  </Button>
                )}

                <Divider />
                <Button size="small" color="inherit" onClick={switchToLocalMode}>
                  {t('connect.useLocalBtn')}
                </Button>
              </Stack>
            </form>
          ) : (
            <>
              <Tabs
                value={tab}
                onChange={(_, v) => {
                  setTab(v);
                  setError('');
                }}
                variant="fullWidth"
                sx={{
                  mb: 2.25,
                  minHeight: 40,
                  p: 0.5,
                  borderRadius: '9999px',
                  bgcolor: theme.md3.surfaceContainer,
                  '& .MuiTabs-indicator': { display: 'none' },
                  '& .MuiTab-root': {
                    minHeight: 34,
                    py: 0.5,
                    borderRadius: '9999px',
                    '&.Mui-selected': {
                      bgcolor:
                        theme.palette.mode === 'dark'
                          ? theme.md3.surfaceHighest
                          : theme.md3.surfaceLowest,
                      color: 'primary.main',
                      fontWeight: 600,
                    },
                  },
                }}
              >
                <Tab
                  icon={<CloudQueueIcon fontSize="small" />}
                  iconPosition="start"
                  label={t('connect.backendTab')}
                />
                <Tab
                  icon={<StorageIcon fontSize="small" />}
                  iconPosition="start"
                  label={t('connect.localTab')}
                />
              </Tabs>

              {tab === 0 ? (
                <form onSubmit={handleConnect}>
                  <Stack spacing={1.75}>
                    <TextField
                      label={t('connect.backendNameLabel')}
                      fullWidth
                      size="small"
                      autoComplete="off"
                      value={nameInput}
                      onChange={(e) => setNameInput(e.target.value)}
                    />
                    <TextField
                      label={t('connect.backendUrlLabel')}
                      helperText={t('connect.backendUrlHint')}
                      fullWidth
                      size="small"
                      required
                      autoComplete="off"
                      value={urlInput}
                      onChange={(e) => setUrlInput(e.target.value)}
                    />
                    <Button type="submit" variant="contained" disabled={connecting} fullWidth>
                      {t('connect.connectBtn')}
                    </Button>
                  </Stack>
                </form>
              ) : (
                <Stack spacing={2}>
                  <PlainHint>{t('connect.localNote')}</PlainHint>
                  <Button variant="contained" fullWidth onClick={switchToLocalMode}>
                    {t('connect.useLocalBtn')}
                  </Button>
                </Stack>
              )}
            </>
          )}

          <Divider sx={{ mt: 2.25, mb: 1.5 }} />
          <Stack direction="row" spacing={1.5} justifyContent="center" alignItems="center">
            <Button
              size="small"
              color="inherit"
              component="a"
              href="https://sub-docs.duaky.com"
              target="_blank"
              rel="noopener noreferrer"
              startIcon={<MenuBookOutlinedIcon fontSize="small" />}
              endIcon={<OpenInNewIcon sx={{ fontSize: 13 }} />}
              sx={{ color: 'text.secondary' }}
            >
              {t('common.docs')}
            </Button>
            <Button
              size="small"
              color="inherit"
              component="a"
              href="https://github.com/imduaky/subscript"
              target="_blank"
              rel="noopener noreferrer"
              endIcon={<OpenInNewIcon sx={{ fontSize: 13 }} />}
              sx={{ color: 'text.secondary' }}
            >
              {t('common.githubRepo')}
            </Button>
          </Stack>
        </CardContent>
      </Card>

      {/* Emergency Root Password Reset Dialog */}
      <AppDialog open={resetRootOpen} onClose={() => setResetRootOpen(false)} maxWidth="xs" fullWidth>
        <form onSubmit={handleResetRootSubmit}>
          <DialogHeader title={t('auth.resetRootTitle')} onClose={() => setResetRootOpen(false)} />
          <DialogContent dividers>
            <Stack spacing={2} sx={{ pt: 0.5 }}>
              {resetErr && <PlainHint severity="error">{resetErr}</PlainHint>}
              <TextField
                label={t('auth.resetRootToken')}
                size="small"
                fullWidth
                required
                autoComplete="off"
                value={resetToken}
                onChange={(e) => setResetToken(e.target.value)}
              />
              <TextField
                label={t('auth.newPassword')}
                type="password"
                size="small"
                fullWidth
                required
                autoComplete="new-password"
                value={newRootPassword}
                onChange={(e) => setNewRootPassword(e.target.value)}
              />
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button
              type="submit"
              variant="contained"
              disabled={!resetToken || newRootPassword.length < 6}
            >
              {t('common.confirm')}
            </Button>
          </DialogActions>
        </form>
      </AppDialog>
    </Box>
  );
}
