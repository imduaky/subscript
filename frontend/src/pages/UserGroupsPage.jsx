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
import {
  NO_PM_SLOT_PROPS,
  formatSourceModeLabel,
  formatSubscriptionFormatLabel,
} from '../utils/uiHelpers.js';
import AppDialog from '../components/AppDialog.jsx';
import ResizableTable from '../components/ResizableTable.jsx';
import PlainHint from '../components/PlainHint.jsx';
import DialogHeader from '../components/DialogHeader.jsx';
import BubblePickerDialog from '../components/BubblePickerDialog.jsx';
import LabelEditor from '../components/LabelEditor.jsx';
import TableToolbar from '../components/TableToolbar.jsx';
import { createLabelsColumn } from '../components/ResourceChips.jsx';
import { UserGroupChip, UserGroupColorPicker } from '../components/UserGroupChip.jsx';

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
  const [color, setColor] = useState('');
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
    setColor('');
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
    setColor(ug.color || '');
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
        color,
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

  const handleDelete = useCallback(
    async (ug) => {
      try {
        await request(`/api/user-groups/${ug.id}`, { method: 'DELETE' });
        setSelectedIds((prev) => prev.filter((id) => id !== ug.id));
        notify(t('common.deleted'), 'success');
        await loadAll();
      } catch (err) {
        notify(err.message, 'error');
      }
    },
    [request, notify, t, loadAll],
  );

  const userNameById = useMemo(
    () => Object.fromEntries(users.map((u) => [u.id, u.username])),
    [users],
  );
  const nodeNameById = useMemo(
    () => Object.fromEntries(globalNodes.map((n) => [n.id, n.name])),
    [globalNodes],
  );
  const nodeGroupNameById = useMemo(
    () => Object.fromEntries(globalNodeGroups.map((g) => [g.id, g.name])),
    [globalNodeGroups],
  );
  const sourceNameById = useMemo(
    () => Object.fromEntries(globalSources.map((s) => [s.id, s.name])),
    [globalSources],
  );
  const pipelineNameById = useMemo(
    () => Object.fromEntries(globalPipelines.map((p) => [p.id, p.name])),
    [globalPipelines],
  );

  const userPickerItems = useMemo(
    () => users.map((u) => ({ id: u.id, label: u.username, labels: u.labels || {} })),
    [users],
  );
  const nodePickerItems = useMemo(
    () =>
      globalNodes.map((n) => ({
        id: n.id,
        label: n.name,
        sublabel: NODE_TYPE_SPECS[n.type]?.label || n.type,
        labels: n.labels || {},
      })),
    [globalNodes],
  );
  const nodeGroupPickerItems = useMemo(
    () =>
      globalNodeGroups.map((g) => ({
        id: g.id,
        label: g.name,
        sublabel: t('groups.memberCount', { count: (g.nodeIds || []).length }),
        labels: g.labels || {},
      })),
    [globalNodeGroups, t],
  );
  const sourcePickerItems = useMemo(
    () =>
      globalSources.map((s) => ({
        id: s.id,
        label: s.name,
        sublabel: s.format
          ? formatSubscriptionFormatLabel(s.format, t)
          : formatSourceModeLabel(s.mode, t),
        labels: s.labels || {},
      })),
    [globalSources, t],
  );
  const pipelinePickerItems = useMemo(
    () =>
      globalPipelines.map((p) => ({
        id: p.id,
        label: p.name,
        sublabel: t('pipelines.stepCount', { count: (p.steps || []).length }),
        labels: p.labels || {},
      })),
    [globalPipelines, t],
  );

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
            {ug.color ? (
              <UserGroupChip group={ug} compact={false} sx={{ height: 24, fontSize: 12 }} />
            ) : (
              <Typography variant="body2" fontWeight={500} noWrap>
                {ug.name}
              </Typography>
            )}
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
                label={userNameById[uid] || uid}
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
              nodes: (ug.nodeIds || []).length,
              groups: (ug.nodeGroupIds || []).length,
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
    [t, userNameById, handleDelete],
  );

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <Box sx={{ px: 0.75, pb: 0.75 }}>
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
              slotProps={NO_PM_SLOT_PROPS}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <TextField
              label={t('common.description')}
              size="small"
              fullWidth
              slotProps={NO_PM_SLOT_PROPS}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />

            <UserGroupColorPicker value={color} onChange={setColor} groupName={name} />

            <Box>
              <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 0.75 }}>
                <Typography variant="body2" fontWeight={500}>{t('userGroups.members')}</Typography>
                <Button size="small" variant="outlined" onClick={() => setActivePicker('users')}>
                  {t('common.select')} ({userIds.length})
                </Button>
              </Stack>
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                {userIds.map((id) => (
                  <Chip key={id} size="small" label={userNameById[id] || id} />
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
                  <Chip key={id} size="small" variant="outlined" label={nodeNameById[id] || id} />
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
                  <Chip key={id} size="small" variant="outlined" label={nodeGroupNameById[id] || id} />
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
                  <Chip key={id} size="small" color="info" variant="outlined" label={sourceNameById[id] || id} />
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
                  <Chip key={id} size="small" color="primary" variant="outlined" label={pipelineNameById[id] || id} />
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
        items={userPickerItems}
        selectedIds={userIds}
        onChange={setUserIds}
      />

      <BubblePickerDialog
        open={activePicker === 'nodes'}
        onClose={() => setActivePicker(null)}
        title={t('userGroups.grantedNodes')}
        items={nodePickerItems}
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
        items={nodeGroupPickerItems}
        selectedIds={nodeGroupIds}
        onChange={setNodeGroupIds}
      />

      <BubblePickerDialog
        open={activePicker === 'sources'}
        onClose={() => setActivePicker(null)}
        title={t('userGroups.grantedSources')}
        items={sourcePickerItems}
        selectedIds={subscriptionIds}
        onChange={setSubscriptionIds}
      />

      <BubblePickerDialog
        open={activePicker === 'pipelines'}
        onClose={() => setActivePicker(null)}
        title={t('userGroups.grantedPipelines')}
        items={pipelinePickerItems}
        selectedIds={pipelineIds}
        onChange={setPipelineIds}
      />
    </Box>
  );
}
