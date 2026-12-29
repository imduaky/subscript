import React, { useEffect, useMemo } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Alert, CssBaseline, Snackbar, ThemeProvider } from '@mui/material';
import { buildAppTheme } from './theme/theme.js';
import { AppProvider, useApp } from './context/AppContext.jsx';
import AppShell from './components/AppShell.jsx';
import ConnectPage from './pages/ConnectPage.jsx';
import NodesPage from './pages/NodesPage.jsx';
import GroupsPage from './pages/GroupsPage.jsx';
import OverridesPage from './pages/OverridesPage.jsx';
import ScriptsPage from './pages/ScriptsPage.jsx';
import PipelinesPage from './pages/PipelinesPage.jsx';
import SubscriptionsPage from './pages/SubscriptionsPage.jsx';
import SubscriptionDebugPage from './pages/SubscriptionDebugPage.jsx';
import SourcesPage from './pages/SourcesPage.jsx';
import SecretsPage from './pages/SecretsPage.jsx';
import UsersPage from './pages/UsersPage.jsx';
import UserGroupsPage from './pages/UserGroupsPage.jsx';
import MePage from './pages/MePage.jsx';
import SettingsPage from './pages/SettingsPage.jsx';

function AppRoutes() {
  const { mode, user, isOwner, resolvedThemeMode, colorTheme, toast, closeToast } = useApp();
  const theme = useMemo(
    () => buildAppTheme(resolvedThemeMode, colorTheme),
    [resolvedThemeMode, colorTheme],
  );

  // Sync MD3 palette tokens & color-scheme to `:root` CSS variables so portals and custom scrollbars inherit them
  useEffect(() => {
    const root = document.documentElement;
    const isDark = resolvedThemeMode === 'dark';
    const t = theme.md3;
    root.style.colorScheme = resolvedThemeMode;
    root.style.setProperty('--sub-primary', t.primary);
    root.style.setProperty('--sub-primary-rgb', t.primaryRgb);
    root.style.setProperty('--sub-on-primary', t.onPrimary);
    root.style.setProperty('--sub-primary-container', t.primaryContainer);
    root.style.setProperty('--sub-on-primary-container', t.onPrimaryContainer);
    root.style.setProperty('--sub-secondary-container', t.secondaryContainer);
    root.style.setProperty('--sub-on-secondary-container', t.onSecondaryContainer);
    root.style.setProperty('--sub-surface', t.surface);
    root.style.setProperty('--sub-surface-lowest', t.surfaceLowest);
    root.style.setProperty('--sub-surface-low', t.surfaceLow);
    root.style.setProperty('--sub-surface-container', t.surfaceContainer);
    root.style.setProperty('--sub-surface-high', t.surfaceHigh);
    root.style.setProperty('--sub-surface-highest', t.surfaceHighest);
    root.style.setProperty('--sub-card-bg', isDark ? t.surfaceLow : t.surfaceLowest);
    root.style.setProperty(
      '--sub-card-shadow',
      isDark
        ? '0 4px 20px rgba(0, 0, 0, 0.24), 0 1px 4px rgba(0, 0, 0, 0.18)'
        : '0 4px 20px rgba(15, 23, 42, 0.045), 0 1px 3px rgba(15, 23, 42, 0.03)',
    );
    root.style.setProperty(
      '--sub-scrollbar-thumb',
      isDark ? 'rgba(180, 196, 214, 0.22)' : 'rgba(15, 23, 42, 0.16)',
    );
    root.style.setProperty(
      '--sub-scrollbar-thumb-hover',
      `rgba(${t.primaryRgb}, ${isDark ? 0.56 : 0.46})`,
    );
    root.style.setProperty('--sub-outline', t.outline);
    root.style.setProperty('--sub-divider', theme.palette.divider);
  }, [theme, resolvedThemeMode]);

  const isReady = mode === 'local' || (mode === 'backend' && Boolean(user));

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <BrowserRouter>
        {!isReady ? (
          <ConnectPage />
        ) : (
          <AppShell>
            <Routes>
              <Route path="/nodes" element={<NodesPage />} />
              <Route path="/groups" element={<GroupsPage />} />
              <Route path="/overrides" element={<OverridesPage />} />
              {mode === 'backend' && (
                <>
                  <Route path="/sources" element={<SourcesPage />} />
                  <Route path="/scripts" element={<Navigate to="/scripts/request" replace />} />
                  <Route path="/scripts/:scriptType" element={<ScriptsPage />} />
                  <Route path="/pipelines" element={<PipelinesPage />} />
                  <Route path="/subscriptions" element={<SubscriptionsPage />} />
                  <Route path="/subscriptions/:id/debug" element={<SubscriptionDebugPage />} />
                  <Route path="/secrets" element={<SecretsPage />} />
                  <Route path="/me" element={<MePage />} />
                  {isOwner && (
                    <>
                      <Route path="/users" element={<UsersPage />} />
                      <Route path="/user-groups" element={<UserGroupsPage />} />
                    </>
                  )}
                </>
              )}
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="*" element={<Navigate to="/nodes" replace />} />
            </Routes>
          </AppShell>
        )}
      </BrowserRouter>

      <Snackbar
        open={toast.open}
        autoHideDuration={3200}
        onClose={closeToast}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      >
        <Alert severity={toast.severity} variant="filled" onClose={closeToast}>
          {toast.message}
        </Alert>
      </Snackbar>
    </ThemeProvider>
  );
}

export default function App() {
  return (
    <AppProvider>
      <AppRoutes />
    </AppProvider>
  );
}
