import React, { useMemo } from 'react';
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
import SettingsPage from './pages/SettingsPage.jsx';

function AppRoutes() {
  const { mode, user, isOwner, resolvedThemeMode, toast, closeToast } = useApp();
  const theme = useMemo(() => buildAppTheme(resolvedThemeMode), [resolvedThemeMode]);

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
