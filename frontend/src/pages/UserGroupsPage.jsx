import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Box,
  Button,
  Chip,
  DialogActions,
  DialogContent,
  Divider,
  IconButton,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import SaveIcon from '@mui/icons-material/Save';
import { useTranslation } from 'react-i18next';
import { NODE_TYPE_SPECS, filterByQuery, sortItemsByLabels } from '@subscript/core';
import { useApp } from '../context/AppContext.jsx';
import AppDialog from '../components/AppDialog.jsx';
import ResizableTable from '../components/ResizableTable.jsx';
import PlainHint from '../components/PlainHint.jsx';
import DialogHeader from '../components/DialogHeader.jsx';
import BubblePickerDialog from '../components/BubblePickerDialog.jsx';
import LabelEditor from '../components/LabelEditor.jsx';
import TableToolbar from '../components/TableToolbar.jsx';
import { createLabelsColumn } from '../components/ResourceChips.jsx';

export default function UserGroupsPage() {
  const { t } = useTranslation();
  const { request, notify, setToolbarContent } = useApp();

  const [userGroups, setUserGroups] = useState([]);
  const [users, setUsers] = useState([]);
  const [globalNodes, setGlobalNodes] = useState([]);
  const [globalNodeGroups, setGlobalNodeGroups] = useState([]);
  const [globalSources, setGlobalSources] = useState([]);
  const [globalPipelines, setGlobalPipelines] = useState([]);
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState([]);

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [labels, setLabels] = useState({});
  const [userIds, setUserIds] = useState([]);
  const [nodeIds, setNodeIds] = useState([]);
  const [nodeLabelSelector, setNodeLabelSelector] = useState('');
  const [nodeGroupIds, setNodeGroupIds] = useState([]);
  const [subscriptionIds, setSubscriptionIds] = useState([]);
  const [pipelineIds, setPipelineIds] = useState([]);

  const [activePicker, setActivePicker] = useState(null);

  const loadAll = useCallback(async () => {
    try {
      const [ugRes, uRes, nRes, gRes, sRes, pRes] = await Promise.all([
        request('/api/user-groups'),
        request('/api/users'),
        request('/api/nodes'),
        request('/api/groups'),
        request('/api/sources'),
        request('/api/pipelines?kind=request'),
      ]);
      setUserGroups(ugRes.userGroups || []);
      // All users (including Owner UserGroup members) can be assigned to any UserGroup
      setUsers(uRes.users || []);
      setGlobalNodes((nRes.nodes || []).filter((n) => !n.isPrivate));
      setGlobalNodeGroups((gRes.groups || []).filter((g) => !g.isPrivate));
      setGlobalSources((sRes.sources || []).filter((s) => !s.isPrivate));
      setGlobalPipelines((pRes.pipelines || []).filter((p) => !p.isPrivate));
    } catch (err) {
      notify(err.message, 'error');
    }
  }, [request, notify]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const filteredUserGroups = useMemo(
    () =>
      sortItemsByLabels(
        filterByQuery(userGroups, search, {
          getText: (ug) => [ug.name, ug.description, ug.nodeLabelSelector],
        }),
      ),
    [userGroups, search],
  );

  const openCreate = useCallback(() => {
    setEditing(null);
    setName('');
    setDescription('');
    setLabels({});
    setUserIds([]);
    setNodeIds([]);
    setNodeLabelSelector('');
    setNodeGroupIds([]);
    setSubscriptionIds([]);
    setPipelineIds([]);
    setOpen(true);
  }, []);

  const handleBatchDelete = useCallback(async () => {
    const deletable = userGroups.filter((ug) => selectedIds.includes(ug.id) && !ug.isOwnerGroup);
    if (deletable.length === 0) return;
    if (!window.confirm(t('common.batchDeleteConfirm', { count: deletable.length }))) return;
    try {
      for (const ug of deletable) {
        await request(`/api/user-groups/${ug.id}`, { method: 'DELETE' });
      }
      setSelectedIds([]);
      notify(t('common.deleted'), 'success');
      await loadAll();
    } catch (err) {
      notify(err.message, 'error');
    }
  }, [userGroups, selectedIds, request, notify, t, loadAll]);

  useEffect(() => {
    setToolbarContent(
      <TableToolbar
        search={search}
        onSearchChange={setSearch}
        selectedCount={selectedIds.length}
        onBatchDelete={handleBatchDelete}
      >
        <Button size="small" variant="contained" startIcon={<AddIcon fontSize="small" />} onClick={openCreate}>
          {t('userGroups.createGroup')}
        </Button>
      </TableToolbar>,
    );
    return () => setToolbarContent(null);
  }, [setToolbarContent, t, search, selectedIds.length, handleBatchDelete, openCreate]);

  const openEdit = (ug) => {
    setEditing(ug);
    setName(ug.name);
    setDescription(ug.description || '');
    setLabels(ug.labels || {});
    setUserIds(ug.userIds || []);
    setNodeIds(ug.nodeIds || []);
    setNodeLabelSelector(ug.nodeLabelSelector || '');
    setNodeGroupIds(ug.nodeGroupIds || []);
    setSubscriptionIds(ug.subscriptionIds || []);
    setPipelineIds(ug.pipelineIds || []);
    setOpen(true);
  };

  const handleSave = async () => {
    try {
      const body = {
        name,
        description,
        labels,
        userIds,
        nodeIds,
        nodeLabelSelector,
        nodeGroupIds,
        subscriptionIds,
        pipelineIds,
      };
      if (editing) await request(`/api/user-groups/${editing.id}`, { method: 'PUT', body });
      else await request('/api/user-groups', { method: 'POST', body });
      setOpen(false);
      notify(t('common.saved'), 'success');
      await loadAll();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleDelete = async (ug) => {
    try {
      await request(`/api/user-groups/${ug.id}`, { method: 'DELETE' });
      setSelectedIds((prev) => prev.filter((id) => id !== ug.id));
      notify(t('common.deleted'), 'success');
      await loadAll();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const columns = useMemo(
    () => [
      {
        id: 'name',
        label: t('common.name'),
        weight: 2,
        minWidth: 155,
        sortable: true,
        render: (ug) => (
          <Stack direction="row" spacing={1} alignItems="center">
            <Typography variant="body2" fontWeight={500} noWrap>
              {ug.name}
            </Typography>
            {ug.isOwnerGroup && (
              <Chip
                size="small"
                color="primary"
                label={t('userGroups.ownerGroupTag')}
                sx={{ height: 19, fontSize: 10.5 }}
              />
            )}
          </Stack>
        ),
      },
      createLabelsColumn(t, setSearch, { weight: 1.7, minWidth: 120 }),
      {
        id: 'members',
        label: t('userGroups.members'),
        weight: 1.8,
        minWidth: 130,
        render: (ug) => (
          <Stack direction="row" spacing={0.5} sx={{ overflow: 'hidden' }}>
            {(ug.userIds || []).map((uid) => (
              <Chip
                key={uid}
                size="small"
                variant="outlined"
                label={users.find((u) => u.id === uid)?.username || uid}
                sx={{ height: 20, fontSize: 11 }}
              />
            ))}
          </Stack>
        ),
      },
      {
        id: 'nodeLabelSelector',
        label: t('userGroups.nodeSelector'),
        weight: 1.4,
        minWidth: 110,
        render: (ug) =>
          ug.nodeLabelSelector ? (
            <Chip size="small" color="info" variant="outlined" label={ug.nodeLabelSelector} sx={{ height: 20, fontSize: 11 }} />
          ) : (
            <Typography variant="caption" color="text.disabled">-</Typography>
          ),
      },
      {
        id: 'resources',
        label: t('userGroups.grants'),
        weight: 2.1,
        minWidth: 155,
        render: (ug) => (
          <Typography variant="caption" color="text.secondary">
            {t('userGroups.grantsSummary', {
              nodes: ug.nodeIds.length,
              groups: ug.nodeGroupIds.length,
              sources: (ug.subscriptionIds || []).length,
              pipelines: (ug.pipelineIds || []).length,
            })}
          </Typography>
        ),
      },
      {
        id: 'actions',
        label: '',
        weight: 0.4,
        minWidth: 50,
        defaultWidth: 56,
        render: (ug) =>
          !ug.isOwnerGroup ? (
            <IconButton
              size="small"
              color="error"
              onClick={(e) => {
                e.stopPropagation();
                handleDelete(ug);
              }}
            >
              <DeleteIcon fontSize="small" />
            </IconButton>
          ) : null,
      },
    ],
    [t, users],
  );

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <Box sx={{ px: 2, py: 0.75, borderBottom: '1px solid', borderColor: 'divider' }}>
        <PlainHint>{t('userGroups.subtitle')}</PlainHint>
      </Box>
      <Box sx={{ flex: 1, minHeight: 0 }}>
        <ResizableTable
          columns={columns}
          rows={filteredUserGroups}
          emptyText={t('common.empty')}
          selectable
          selectedIds={selectedIds}
          onSelectionChange={setSelectedIds}
          onRowClick={openEdit}
        />
      </Box>

      <AppDialog open={open} onClose={() => setOpen(false)} maxWidth="sm" fullWidth>
        <DialogHeader
          title={editing ? t('userGroups.editGroup') : t('userGroups.createGroup')}
          onClose={() => setOpen(false)}
        />
        <DialogContent dividers>
          <Stack spacing={2} sx={{ pt: 0.5 }}>
            <TextField
              label={t('common.name')}
              size="small"
              fullWidth
              required
              autoComplete="off"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <TextField
              label={t('common.description')}
              size="small"
              fullWidth
              autoComplete="off"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />

            <Box>
              <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 0.75 }}>
                <Typography variant="body2" fontWeight={500}>{t('userGroups.members')}</Typography>
                <Button size="small" variant="outlined" onClick={() => setActivePicker('users')}>
                  {t('common.select')} ({userIds.length})
                </Button>
              </Stack>
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                {userIds.map((id) => (
                  <Chip key={id} size="small" label={users.find((u) => u.id === id)?.username || id} />
                ))}
              </Box>
            </Box>

            <Box>
              <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 0.75 }}>
                <Typography variant="body2" fontWeight={500}>{t('userGroups.grantedNodes')}</Typography>
                <Button size="small" variant="outlined" onClick={() => setActivePicker('nodes')}>
                  {t('common.select')} ({nodeIds.length}{nodeLabelSelector ? ` + ${nodeLabelSelector}` : ''})
                </Button>
              </Stack>
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                {nodeLabelSelector && (
                  <Chip
                    size="small"
                    color="info"
                    label={`${t('common.labels')}: ${nodeLabelSelector}`}
                    onDelete={() => setNodeLabelSelector('')}
                  />
                )}
                {nodeIds.map((id) => (
                  <Chip key={id} size="small" variant="outlined" label={globalNodes.find((n) => n.id === id)?.name || id} />
                ))}
              </Box>
            </Box>

            <Box>
              <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 0.75 }}>
                <Typography variant="body2" fontWeight={500}>{t('userGroups.grantedNodeGroups')}</Typography>
                <Button size="small" variant="outlined" onClick={() => setActivePicker('nodeGroups')}>
                  {t('common.select')} ({nodeGroupIds.length})
                </Button>
              </Stack>
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                {nodeGroupIds.map((id) => (
                  <Chip key={id} size="small" variant="outlined" label={globalNodeGroups.find((g) => g.id === id)?.name || id} />
                ))}
              </Box>
            </Box>

            <Box>
              <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 0.75 }}>
                <Typography variant="body2" fontWeight={500}>{t('userGroups.grantedSources')}</Typography>
                <Button size="small" variant="outlined" onClick={() => setActivePicker('sources')}>
                  {t('common.select')} ({subscriptionIds.length})
                </Button>
              </Stack>
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                {subscriptionIds.map((id) => (
                  <Chip key={id} size="small" color="info" variant="outlined" label={globalSources.find((s) => s.id === id)?.name || id} />
                ))}
              </Box>
            </Box>

            <Box>
              <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 0.75 }}>
                <Typography variant="body2" fontWeight={500}>{t('userGroups.grantedPipelines')}</Typography>
                <Button size="small" variant="outlined" onClick={() => setActivePicker('pipelines')}>
                  {t('common.select')} ({pipelineIds.length})
                </Button>
              </Stack>
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                {pipelineIds.map((id) => (
                  <Chip key={id} size="small" color="primary" variant="outlined" label={globalPipelines.find((p) => p.id === id)?.name || id} />
                ))}
              </Box>
            </Box>

            <Divider />
            <LabelEditor labels={labels} onChange={setLabels} allItems={userGroups} />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button variant="contained" startIcon={<SaveIcon />} onClick={handleSave} disabled={!name.trim()}>
            {t('common.save')}
          </Button>
        </DialogActions>
      </AppDialog>

      <BubblePickerDialog
        open={activePicker === 'users'}
        onClose={() => setActivePicker(null)}
        title={t('userGroups.members')}
        items={users.map((u) => ({ id: u.id, label: u.username, labels: u.labels || {} }))}
        selectedIds={userIds}
        onChange={setUserIds}
      />

      <BubblePickerDialog
        open={activePicker === 'nodes'}
        onClose={() => setActivePicker(null)}
        title={t('userGroups.grantedNodes')}
        items={globalNodes.map((n) => ({
          id: n.id,
          label: n.name,
          sublabel: NODE_TYPE_SPECS[n.type]?.label || n.type,
          labels: n.labels || {},
        }))}
        selectedIds={nodeIds}
        onChange={setNodeIds}
        enableLabelSelector
        labelSelector={nodeLabelSelector}
        onLabelSelectorChange={setNodeLabelSelector}
      />

      <BubblePickerDialog
        open={activePicker === 'nodeGroups'}
        onClose={() => setActivePicker(null)}
        title={t('userGroups.grantedNodeGroups')}
        items={globalNodeGroups.map((g) => ({
          id: g.id,
          label: g.name,
          sublabel: t('groups.memberCount', { count: (g.nodeIds || []).length }),
          labels: g.labels || {},
        }))}
        selectedIds={nodeGroupIds}
        onChange={setNodeGroupIds}
      />

      <BubblePickerDialog
        open={activePicker === 'sources'}
        onClose={() => setActivePicker(null)}
        title={t('userGroups.grantedSources')}
        items={globalSources.map((s) => ({
          id: s.id,
          label: s.name,
          sublabel: s.format || s.mode,
          labels: s.labels || {},
        }))}
        selectedIds={subscriptionIds}
        onChange={setSubscriptionIds}
      />

      <BubblePickerDialog
        open={activePicker === 'pipelines'}
        onClose={() => setActivePicker(null)}
        title={t('userGroups.grantedPipelines')}
        items={globalPipelines.map((p) => ({
          id: p.id,
          label: p.name,
          sublabel: t('pipelines.stepCount', { count: (p.steps || []).length }),
          labels: p.labels || {},
        }))}
        selectedIds={pipelineIds}
        onChange={setPipelineIds}
      />
    </Box>
  );
}
