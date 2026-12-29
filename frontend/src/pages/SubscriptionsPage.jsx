import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  DialogActions,
  DialogContent,
  Divider,
  FormControl,
  FormControlLabel,
  Grid,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  Switch,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Tabs,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddLinkIcon from '@mui/icons-material/AddLink';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import DeleteIcon from '@mui/icons-material/Delete';
import BugReportIcon from '@mui/icons-material/BugReport';
import HistoryIcon from '@mui/icons-material/History';
import VpnKeyIcon from '@mui/icons-material/VpnKey';
import PublicIcon from '@mui/icons-material/Public';
import SaveIcon from '@mui/icons-material/Save';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { filterByQuery, sortItemsByLabels } from '@subscript/core';
import { useApp } from '../context/AppContext.jsx';
import { buildApiUrl } from '../services/api.js';
import { toDateTimeLocalString, copyTextWithToast } from '../utils/uiHelpers.js';
import AppDialog from '../components/AppDialog.jsx';
import FieldHint from '../components/FieldHint.jsx';
import PlainHint from '../components/PlainHint.jsx';
import ResizableTable from '../components/ResizableTable.jsx';
import DialogHeader from '../components/DialogHeader.jsx';
import LabelEditor from '../components/LabelEditor.jsx';
import PipelineConfigForm from '../components/PipelineConfigForm.jsx';
import TableToolbar from '../components/TableToolbar.jsx';
import TypeFilterSelect from '../components/TypeFilterSelect.jsx';
import { createLabelsColumn } from '../components/ResourceChips.jsx';

function buildDefaultConfigValues(pipeline, existing = {}) {
  const next = structuredClone(existing || {});
  const scripts = (pipeline?.scriptsMeta || []).filter((s) => s.enabled !== false);
  for (const s of scripts) {
    const current = { ...(next[s.id] || {}) };
    for (const [k, def] of Object.entries(s.configureSchema || {})) {
      if (current[k] === undefined) current[k] = def.defaultValue;
    }
    next[s.id] = current;
  }
  return next;
}

export default function SubscriptionsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { backendUrl, request, notify, setToolbarContent } = useApp();

  const [pipelines, setPipelines] = useState([]);
  const [links, setLinks] = useState([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedIds, setSelectedIds] = useState([]);

  // Tabbed Create / Edit Subscription Link dialog state
  // Tabs: 0 = Config, 1 = Limits & Labels, 2 = Access Logs (edit mode only)
  const [formOpen, setFormOpen] = useState(false);
  const [dialogTab, setDialogTab] = useState(0);
  const [editingLink, setEditingLink] = useState(null);
  const [linkName, setLinkName] = useState('');
  const [pipelineId, setPipelineId] = useState('');
  const [copySourceId, setCopySourceId] = useState('');
  const [configValues, setConfigValues] = useState({});
  const [linkLabels, setLinkLabels] = useState({});
  const [expiresAtStr, setExpiresAtStr] = useState('');
  const [maxUsesStr, setMaxUsesStr] = useState('');
  const [securityAudit, setSecurityAudit] = useState(false);
  const [enabled, setEnabled] = useState(true);

  // Access logs & ip.sb geo lookup state (displayed inside Tab 2)
  const [logs, setLogs] = useState([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [geoByIp, setGeoByIp] = useState({});
  const [geoLoadingIp, setGeoLoadingIp] = useState({});

  // Reset token confirmation dialog
  const [resetOpen, setResetOpen] = useState(false);
  const [resetTarget, setResetTarget] = useState(null);
  const [resetCountFlag, setResetCountFlag] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [pRes, lRes] = await Promise.all([
        request('/api/pipelines?kind=request'),
        request('/api/subscriptions'),
      ]);
      setPipelines(pRes.pipelines || []);
      setLinks(lRes.links || []);
    } catch (err) {
      notify(err.message, 'error');
    }
  }, [request, notify]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const pipelineById = useMemo(
    () => Object.fromEntries(pipelines.map((p) => [p.id, p])),
    [pipelines],
  );

  const filteredLinks = useMemo(() => {
    const byStatus =
      statusFilter === 'all'
        ? links
        : links.filter((l) => (statusFilter === 'enabled' ? Boolean(l.enabled) : !l.enabled));
    return sortItemsByLabels(
      filterByQuery(byStatus, search, {
        getText: (l) => [l.name, pipelineById[l.pipelineId]?.name || ''],
      }),
    );
  }, [links, statusFilter, search, pipelineById]);

  const formPipeline = useMemo(
    () => pipelineById[pipelineId] || null,
    [pipelineById, pipelineId],
  );

  const loadLogsForLink = useCallback(
    async (linkId) => {
      if (!linkId) return;
      setLogsLoading(true);
      try {
        const res = await request(`/api/subscriptions/${linkId}/logs?limit=100`);
        setLogs(res.logs || []);
      } catch (err) {
        notify(err.message, 'error');
      } finally {
        setLogsLoading(false);
      }
    },
    [request, notify],
  );

  const openCreateDialog = useCallback(() => {
    const defaultPipe = pipelines[0] || null;
    setEditingLink(null);
    setDialogTab(0);
    setLinkName('');
    setPipelineId(defaultPipe?.id || '');
    setCopySourceId('');
    setConfigValues(buildDefaultConfigValues(defaultPipe, {}));
    setLinkLabels({});
    setExpiresAtStr('');
    setMaxUsesStr('');
    setSecurityAudit(false);
    setEnabled(true);
    setLogs([]);
    setFormOpen(true);
  }, [pipelines]);

  const openEditDialog = useCallback(
    (link, initialTab = 0) => {
      const pipe = pipelineById[link.pipelineId] || null;
      setEditingLink(link);
      setDialogTab(initialTab);
      setLinkName(link.name || '');
      setPipelineId(link.pipelineId || '');
      setCopySourceId('');
      setConfigValues(buildDefaultConfigValues(pipe, link.configValues || {}));
      setLinkLabels(link.labels || {});
      setExpiresAtStr(toDateTimeLocalString(link.expiresAt));
      setMaxUsesStr(link.maxUses ? String(link.maxUses) : '');
      setSecurityAudit(Boolean(link.securityAudit));
      setEnabled(Boolean(link.enabled));
      setLogs([]);
      setFormOpen(true);
      if (initialTab === 2) {
        loadLogsForLink(link.id);
      }
    },
    [pipelineById, loadLogsForLink],
  );

  const handleTabChange = (_, nextTab) => {
    setDialogTab(nextTab);
    if (nextTab === 2 && editingLink) {
      loadLogsForLink(editingLink.id);
    }
  };

  const handleCopyFromExisting = (sourceLinkId) => {
    setCopySourceId(sourceLinkId);
    const src = links.find((l) => l.id === sourceLinkId);
    if (!src) return;
    const targetPipe = pipelineById[src.pipelineId] || null;
    setPipelineId(src.pipelineId || '');
    setConfigValues(buildDefaultConfigValues(targetPipe, src.configValues || {}));
    setSecurityAudit(Boolean(src.securityAudit));
    setLinkLabels(structuredClone(src.labels || {}));
    notify(t('subscriptions.copiedConfigFrom', { name: src.name }), 'info');
  };

  const handleFormPipelineChange = (nextPipeId) => {
    setPipelineId(nextPipeId);
    const nextPipe = pipelineById[nextPipeId] || null;
    setConfigValues((prev) => buildDefaultConfigValues(nextPipe, prev));
  };

  const handleBatchDelete = useCallback(async () => {
    if (selectedIds.length === 0) return;
    if (!window.confirm(t('common.batchDeleteConfirm', { count: selectedIds.length }))) return;
    try {
      for (const id of selectedIds) {
        await request(`/api/subscriptions/${id}`, { method: 'DELETE' });
      }
      setSelectedIds([]);
      notify(t('common.deleted'), 'success');
      await loadData();
    } catch (err) {
      notify(err.message, 'error');
    }
  }, [selectedIds, request, notify, t, loadData]);

  useEffect(() => {
    setToolbarContent(
      <TableToolbar
        search={search}
        onSearchChange={setSearch}
        searchWidth={{ xs: 155, sm: 260 }}
        leftExtra={
          <TypeFilterSelect
            value={statusFilter}
            onChange={setStatusFilter}
            options={[
              { value: 'enabled', label: t('common.enabled') },
              { value: 'disabled', label: t('common.disabledOption') },
            ]}
            allLabel={t('subscriptions.statusCol')}
            minWidth={102}
          />
        }
        selectedCount={selectedIds.length}
        onBatchDelete={handleBatchDelete}
      >
        <Button
          size="small"
          variant="contained"
          startIcon={<AddLinkIcon fontSize="small" />}
          onClick={openCreateDialog}
          disabled={pipelines.length === 0}
        >
          {t('subscriptions.createLink')}
        </Button>
      </TableToolbar>,
    );
    return () => setToolbarContent(null);
  }, [setToolbarContent, t, search, statusFilter, selectedIds.length, handleBatchDelete, openCreateDialog, pipelines.length]);

  const updateField = (scriptId, key, val) => {
    setConfigValues((prev) => ({
      ...prev,
      [scriptId]: { ...(prev[scriptId] || {}), [key]: val },
    }));
  };

  const handleSaveLink = async () => {
    try {
      const expiresAt = expiresAtStr ? new Date(expiresAtStr).getTime() : null;
      const maxUses = maxUsesStr ? Number(maxUsesStr) : null;
      const body = {
        name: linkName,
        labels: linkLabels,
        pipelineId: pipelineId || null,
        configValues,
        expiresAt,
        maxUses,
        securityAudit,
        enabled,
      };
      if (editingLink) {
        await request(`/api/subscriptions/${editingLink.id}`, { method: 'PUT', body });
      } else {
        await request('/api/subscriptions', { method: 'POST', body });
      }
      setFormOpen(false);
      notify(t('common.saved'), 'success');
      await loadData();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleToggleLink = useCallback(
    async (link) => {
      try {
        await request(`/api/subscriptions/${link.id}`, {
          method: 'PUT',
          body: { enabled: !link.enabled },
        });
        await loadData();
      } catch (err) {
        notify(err.message, 'error');
      }
    },
    [request, notify, loadData],
  );

  const handleDeleteLink = useCallback(
    async (link) => {
      try {
        await request(`/api/subscriptions/${link.id}`, { method: 'DELETE' });
        setSelectedIds((prev) => prev.filter((id) => id !== link.id));
        notify(t('common.deleted'), 'success');
        await loadData();
      } catch (err) {
        notify(err.message, 'error');
      }
    },
    [request, notify, t, loadData],
  );

  const lookupIpGeo = useCallback(
    async (ip) => {
      if (!ip || geoByIp[ip] || geoLoadingIp[ip]) return;
      setGeoLoadingIp((prev) => ({ ...prev, [ip]: true }));
      try {
        const res = await request(`/api/ip-geo?ip=${encodeURIComponent(ip)}`);
        setGeoByIp((prev) => ({ ...prev, [ip]: res }));
      } catch (err) {
        setGeoByIp((prev) => ({ ...prev, [ip]: { error: err.message } }));
      } finally {
        setGeoLoadingIp((prev) => ({ ...prev, [ip]: false }));
      }
    },
    [geoByIp, geoLoadingIp, request],
  );

  const openResetTokenDialog = useCallback((link) => {
    setResetTarget(link);
    setResetCountFlag(false);
    setResetOpen(true);
  }, []);

  const handleConfirmResetToken = async () => {
    if (!resetTarget) return;
    try {
      const res = await request(`/api/subscriptions/${resetTarget.id}/reset-token`, {
        method: 'POST',
        body: { resetUsedCount: resetCountFlag },
      });
      setResetOpen(false);
      if (editingLink && editingLink.id === resetTarget.id) {
        setEditingLink(res.link);
      }
      notify(t('subscriptions.tokenResetSuccess'), 'success');
      await loadData();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const buildFullSubUrl = (token) => {
    const raw = buildApiUrl(backendUrl, `/sub/${token}`);
    if (/^https?:\/\//i.test(raw)) return raw;
    return `${window.location.origin}${raw}`;
  };

  const formatGeoSummary = (geo) => {
    if (!geo) return '';
    if (geo.error) return geo.error;
    if (geo.isPrivate) return t('subscriptions.geoLocal');
    const parts = [geo.country, geo.region, geo.city].filter(Boolean);
    const org = geo.isp || geo.organization;
    return [parts.join(' / '), org].filter(Boolean).join(' · ');
  };

  const columns = useMemo(
    () => [
      {
        id: 'name',
        label: t('subscriptions.linkName'),
        weight: 2.2,
        minWidth: 155,
        sortable: true,
        render: (link) => (
          <Box>
            <Typography variant="body2" fontWeight={600} noWrap>
              {link.name}
            </Typography>
            <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'monospace' }}>
              /sub/{link.token.slice(0, 12)}...
            </Typography>
          </Box>
        ),
      },
      {
        id: 'pipeline',
        label: t('subscriptions.pipeline'),
        weight: 1.3,
        minWidth: 105,
        render: (link) => (
          <Typography variant="caption" color="text.secondary" noWrap>
            {pipelineById[link.pipelineId]?.name || '-'}
          </Typography>
        ),
      },
      createLabelsColumn(t, setSearch, { weight: 1.8, minWidth: 120 }),
      {
        id: 'expiresAt',
        label: t('common.expiry'),
        weight: 1.3,
        minWidth: 105,
        render: (link) =>
          link.expiresAt ? new Date(link.expiresAt).toLocaleString() : t('common.lifetime'),
      },
      {
        id: 'usage',
        label: t('subscriptions.usageCol'),
        weight: 1.1,
        minWidth: 96,
        sortable: true,
        sortValue: (link) => link.usedCount || 0,
        render: (link) => (
          <Tooltip title={t('subscriptions.viewLogs')}>
            <Chip
              size="small"
              clickable
              variant="outlined"
              color={link.usedCount > 0 ? 'primary' : 'default'}
              icon={<HistoryIcon sx={{ fontSize: 14 }} />}
              label={
                link.maxUses
                  ? t('subscriptions.usage', { used: link.usedCount, max: link.maxUses })
                  : `${link.usedCount} / ${t('subscriptions.unlimited')}`
              }
              onClick={(e) => {
                e.stopPropagation();
                openEditDialog(link, 2);
              }}
              sx={{ height: 22, fontSize: 11 }}
            />
          </Tooltip>
        ),
      },
      {
        id: 'enabled',
        label: t('subscriptions.statusCol'),
        weight: 0.7,
        minWidth: 68,
        render: (link) => (
          <Box onClick={(e) => e.stopPropagation()}>
            <Switch size="small" checked={link.enabled} onChange={() => handleToggleLink(link)} />
          </Box>
        ),
      },
      {
        id: 'actions',
        label: '',
        weight: 1.4,
        minWidth: 148,
        render: (link) => (
          <Stack direction="row" spacing={0.25} onClick={(e) => e.stopPropagation()}>
            <Tooltip title={t('subscriptions.viewLogs')}>
              <IconButton size="small" onClick={() => openEditDialog(link, 2)}>
                <HistoryIcon fontSize="small" />
              </IconButton>
            </Tooltip>
            <Tooltip title={t('subscriptions.resetToken')}>
              <IconButton size="small" color="warning" onClick={() => openResetTokenDialog(link)}>
                <VpnKeyIcon fontSize="small" />
              </IconButton>
            </Tooltip>
            <Tooltip title={t('common.debug')}>
              <IconButton size="small" color="info" onClick={() => navigate(`/subscriptions/${link.id}/debug`)}>
                <BugReportIcon fontSize="small" />
              </IconButton>
            </Tooltip>
            <Tooltip title={t('subscriptions.copyUrl')}>
              <IconButton
                size="small"
                color="primary"
                onClick={() => copyTextWithToast(buildFullSubUrl(link.token), notify, t('common.copied'))}
              >
                <ContentCopyIcon fontSize="small" />
              </IconButton>
            </Tooltip>
            <IconButton size="small" color="error" onClick={() => handleDeleteLink(link)}>
              <DeleteIcon fontSize="small" />
            </IconButton>
          </Stack>
        ),
      },
    ],
    [t, backendUrl, pipelineById, navigate, openEditDialog, openResetTokenDialog, handleToggleLink, handleDeleteLink, notify],
  );

  const copyCandidates = useMemo(
    () => links.filter((l) => !editingLink || l.id !== editingLink.id),
    [links, editingLink],
  );

  return (
    <Box sx={{ height: '100%' }}>
      <ResizableTable
        columns={columns}
        rows={filteredLinks}
        emptyText={t('common.empty')}
        selectable
        selectedIds={selectedIds}
        onSelectionChange={setSelectedIds}
        onRowClick={(link) => openEditDialog(link, 0)}
      />

      {/* Tabbed Subscription Link Create / Edit Dialog: Config | Limits & Labels | Access Logs */}
      <AppDialog open={formOpen} onClose={() => setFormOpen(false)} maxWidth="md" fullWidth>
        <DialogHeader
          title={editingLink ? `${t('subscriptions.editLink')} · ${editingLink.name}` : t('subscriptions.createLink')}
          onClose={() => setFormOpen(false)}
        />
        <Box sx={{ px: 3, pb: 0.75 }}>
          <Tabs
            value={dialogTab}
            onChange={handleTabChange}
            variant="scrollable"
            scrollButtons="auto"
            sx={{
              minHeight: 38,
              p: 0.45,
              borderRadius: '9999px',
              bgcolor: 'var(--sub-surface-high)',
              display: 'inline-flex',
              maxWidth: '100%',
              '& .MuiTabs-indicator': { display: 'none' },
              '& .MuiTab-root': {
                minHeight: 32,
                py: 0.5,
                px: 2,
                borderRadius: '9999px',
                '&.Mui-selected': {
                  bgcolor: 'var(--sub-card-bg)',
                  color: 'primary.main',
                  fontWeight: 600,
                },
              },
            }}
          >
            <Tab label={t('subscriptions.tabConfig')} />
            <Tab label={t('subscriptions.tabLimits')} />
            {editingLink && <Tab label={t('subscriptions.tabLogs')} />}
          </Tabs>
        </Box>

        <DialogContent sx={{ minHeight: 360 }}>
          {dialogTab === 0 && (
            <Stack spacing={2} sx={{ pt: 0.5 }}>
              {copyCandidates.length > 0 && (
                <FormControl size="small" fullWidth>
                  <InputLabel>{t('subscriptions.copyFromExisting')}</InputLabel>
                  <Select
                    label={t('subscriptions.copyFromExisting')}
                    value={copySourceId}
                    onChange={(e) => handleCopyFromExisting(e.target.value)}
                  >
                    <MenuItem value="">-</MenuItem>
                    {copyCandidates.map((l) => (
                      <MenuItem key={l.id} value={l.id}>
                        {l.name} ({pipelineById[l.pipelineId]?.name || '-'})
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
              )}

              <Grid container spacing={1.5}>
                <Grid size={{ xs: 12, sm: 6 }}>
                  <TextField
                    label={t('subscriptions.linkName')}
                    size="small"
                    fullWidth
                    required
                    autoComplete="off"
                    value={linkName}
                    onChange={(e) => setLinkName(e.target.value)}
                  />
                </Grid>
                <Grid size={{ xs: 12, sm: 6 }}>
                  <FormControl size="small" fullWidth required>
                    <InputLabel>{t('subscriptions.pipeline')}</InputLabel>
                    <Select
                      label={t('subscriptions.pipeline')}
                      value={pipelineId}
                      onChange={(e) => handleFormPipelineChange(e.target.value)}
                    >
                      {pipelines.map((p) => (
                        <MenuItem key={p.id} value={p.id}>
                          {p.name}
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                </Grid>
              </Grid>

              <Divider />

              <PipelineConfigForm
                scripts={formPipeline?.scriptsMeta || []}
                values={configValues}
                onChange={updateField}
              />
            </Stack>
          )}

          {dialogTab === 1 && (
            <Stack spacing={2} sx={{ pt: 0.5 }}>
              <Grid container spacing={1.5}>
                <Grid size={{ xs: 12, sm: 6 }}>
                  <TextField
                    label={t('subscriptions.expiresAt')}
                    type="datetime-local"
                    size="small"
                    fullWidth
                    slotProps={{ inputLabel: { shrink: true } }}
                    value={expiresAtStr}
                    onChange={(e) => setExpiresAtStr(e.target.value)}
                  />
                </Grid>
                <Grid size={{ xs: 12, sm: 6 }}>
                  <TextField
                    label={t('subscriptions.maxUses')}
                    type="number"
                    size="small"
                    fullWidth
                    value={maxUsesStr}
                    onChange={(e) => setMaxUsesStr(e.target.value)}
                  />
                </Grid>
              </Grid>

              <Stack direction="row" spacing={2} flexWrap="wrap">
                <FormControlLabel
                  control={
                    <Switch
                      size="small"
                      checked={securityAudit}
                      onChange={(e) => setSecurityAudit(e.target.checked)}
                    />
                  }
                  label={<FieldHint label={t('scripts.auditSwitch')} description={t('terms.securityAudit')} />}
                />
                {editingLink && (
                  <FormControlLabel
                    control={
                      <Switch
                        size="small"
                        checked={enabled}
                        onChange={(e) => setEnabled(e.target.checked)}
                      />
                    }
                    label={t('subscriptions.statusCol')}
                  />
                )}
              </Stack>

              <Divider />
              <LabelEditor labels={linkLabels} onChange={setLinkLabels} allItems={links} />
            </Stack>
          )}

          {dialogTab === 2 && editingLink && (
            <Box sx={{ pt: 0.5 }}>
              {logsLoading ? (
                <Box sx={{ display: 'flex', justifyContent: 'center', py: 5 }}>
                  <CircularProgress size={28} />
                </Box>
              ) : logs.length === 0 ? (
                <PlainHint>{t('subscriptions.noAccessLogs')}</PlainHint>
              ) : (
                <Box sx={{ overflowX: 'auto' }}>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>{t('subscriptions.logTime')}</TableCell>
                        <TableCell>{t('subscriptions.logStatus')}</TableCell>
                        <TableCell>{t('subscriptions.logIp')}</TableCell>
                        <TableCell>{t('subscriptions.logLocation')}</TableCell>
                        <TableCell>{t('subscriptions.logUserAgent')}</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {logs.map((entry) => {
                        const geo = geoByIp[entry.ip];
                        const loadingGeo = Boolean(geoLoadingIp[entry.ip]);
                        return (
                          <TableRow key={entry.id}>
                            <TableCell sx={{ whiteSpace: 'nowrap', fontSize: 12 }}>
                              {new Date(entry.requestedAt).toLocaleString()}
                            </TableCell>
                            <TableCell>
                              <Chip
                                size="small"
                                color={entry.statusCode >= 400 ? 'error' : 'success'}
                                variant="outlined"
                                label={entry.statusCode}
                                sx={{ height: 20, fontSize: 11 }}
                              />
                            </TableCell>
                            <TableCell sx={{ fontFamily: 'monospace', fontSize: 12, whiteSpace: 'nowrap' }}>
                              {entry.ip || '-'}
                            </TableCell>
                            <TableCell sx={{ fontSize: 12 }}>
                              {geo ? (
                                <Typography variant="caption" color={geo.error ? 'error' : 'text.primary'}>
                                  {formatGeoSummary(geo)}
                                </Typography>
                              ) : entry.ip ? (
                                <Button
                                  size="small"
                                  variant="text"
                                  startIcon={
                                    loadingGeo ? <CircularProgress size={12} /> : <PublicIcon fontSize="small" />
                                  }
                                  disabled={loadingGeo}
                                  onClick={() => lookupIpGeo(entry.ip)}
                                  sx={{ py: 0, minHeight: 24, fontSize: 11 }}
                                >
                                  {t('subscriptions.lookupGeo')}
                                </Button>
                              ) : (
                                '-'
                              )}
                            </TableCell>
                            <TableCell
                              sx={{
                                fontFamily: 'monospace',
                                fontSize: 11,
                                maxWidth: 240,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                              title={entry.userAgent}
                            >
                              {entry.userAgent || '-'}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </Box>
              )}
            </Box>
          )}
        </DialogContent>

        <DialogActions>
          {editingLink && (
            <Button
              color="warning"
              startIcon={<VpnKeyIcon />}
              onClick={() => openResetTokenDialog(editingLink)}
              sx={{ mr: 'auto' }}
            >
              {t('subscriptions.resetToken')}
            </Button>
          )}
          {dialogTab !== 2 && (
            <Button
              variant="contained"
              startIcon={<SaveIcon />}
              onClick={handleSaveLink}
              disabled={!linkName.trim() || !pipelineId}
            >
              {t('common.save')}
            </Button>
          )}
        </DialogActions>
      </AppDialog>

      {/* Reset Subscription Token Confirmation Dialog */}
      <AppDialog open={resetOpen} onClose={() => setResetOpen(false)} maxWidth="xs" fullWidth>
        <DialogHeader title={t('subscriptions.resetToken')} onClose={() => setResetOpen(false)} />
        <DialogContent dividers>
          <Stack spacing={1.5}>
            <PlainHint severity="warning">{t('subscriptions.resetTokenConfirm')}</PlainHint>
            <FormControlLabel
              control={
                <Checkbox
                  size="small"
                  checked={resetCountFlag}
                  onChange={(e) => setResetCountFlag(e.target.checked)}
                />
              }
              label={t('subscriptions.resetUsedCountOption')}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button variant="contained" color="warning" onClick={handleConfirmResetToken}>
            {t('common.confirm')}
          </Button>
        </DialogActions>
      </AppDialog>
    </Box>
  );
}
