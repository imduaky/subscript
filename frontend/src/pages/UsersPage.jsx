import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Box,
  Button,
  Chip,
  DialogActions,
  DialogContent,
  Divider,
  FormControl,
  FormControlLabel,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  Switch,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from '@mui/material';
import PersonAddIcon from '@mui/icons-material/PersonAdd';
import DeleteIcon from '@mui/icons-material/Delete';
import DeleteSweepIcon from '@mui/icons-material/DeleteSweep';
import RestoreIcon from '@mui/icons-material/Restore';
import ArchiveIcon from '@mui/icons-material/Archive';
import LockResetIcon from '@mui/icons-material/LockReset';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import SaveIcon from '@mui/icons-material/Save';
import { useTranslation } from 'react-i18next';
import { filterByQuery, sortItemsByLabels } from '@subscript/core';
import { useApp } from '../context/AppContext.jsx';
import {
  NO_PM_SLOT_PROPS,
  toDateTimeLocalString,
  copyTextWithToast,
} from '../utils/uiHelpers.js';
import AppDialog from '../components/AppDialog.jsx';
import ResizableTable from '../components/ResizableTable.jsx';
import PlainHint from '../components/PlainHint.jsx';
import DialogHeader from '../components/DialogHeader.jsx';
import LabelEditor from '../components/LabelEditor.jsx';
import TableToolbar from '../components/TableToolbar.jsx';
import { createLabelsColumn } from '../components/ResourceChips.jsx';
import { UserGroupChip } from '../components/UserGroupChip.jsx';

export default function UsersPage() {
  const { t } = useTranslation();
  const { user: currentUser, request, notify, setToolbarContent } = useApp();

  const [users, setUsers] = useState([]);
  const [userGroups, setUserGroups] = useState([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState([]);

  const [createOpen, setCreateOpen] = useState(false);
  const [username, setUsername] = useState('');
  const [createLifetime, setCreateLifetime] = useState(true);
  const [createExpiresStr, setCreateExpiresStr] = useState('');
  const [createLabels, setCreateLabels] = useState({});
  const [selectedGroupIds, setSelectedGroupIds] = useState([]);

  // Separate boolean open state from payload so closing animation never flashes empty/changed content
  const [revealOpen, setRevealOpen] = useState(false);
  const [credentialReveal, setCredentialReveal] = useState(null);

  const [editOpen, setEditOpen] = useState(false);
  const [editTarget, setEditTarget] = useState(null);
  const [editLifetime, setEditLifetime] = useState(true);
  const [editExpiresStr, setEditExpiresStr] = useState('');
  const [editLabels, setEditLabels] = useState({});
  const [editGroupIds, setEditGroupIds] = useState([]);

  const loadAll = useCallback(async () => {
    try {
      const [uRes, ugRes] = await Promise.all([request('/api/users'), request('/api/user-groups')]);
      setUsers(uRes.users || []);
      setUserGroups(ugRes.userGroups || []);
    } catch (err) {
      notify(err.message, 'error');
    }
  }, [request, notify]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const ownerGroupId = useMemo(
    () => userGroups.find((g) => g.isOwnerGroup)?.id || null,
    [userGroups],
  );

  const archivedCount = useMemo(
    () => users.filter((u) => u.status === 'archived').length,
    [users],
  );

  const filteredUsers = useMemo(() => {
    let list = users;
    if (statusFilter === 'active') list = list.filter((u) => u.status === 'active');
    else if (statusFilter === 'archived') list = list.filter((u) => u.status === 'archived');
    return sortItemsByLabels(
      filterByQuery(list, search, {
        getText: (u) => [u.username, u.status, ...(u.userGroups || []).map((g) => g.name)],
      }),
    );
  }, [users, statusFilter, search]);

  const handlePurgeArchived = useCallback(async () => {
    if (!window.confirm(t('users.purgeArchivedConfirm', { count: archivedCount }))) return;
    try {
      const res = await request('/api/users/purge-archived', { method: 'POST' });
      notify(t('users.purgedSuccess', { count: res.purgedCount }), 'success');
      await loadAll();
    } catch (err) {
      notify(err.message, 'error');
    }
  }, [archivedCount, request, notify, t, loadAll]);

  const handleBatchDelete = useCallback(async () => {
    const deletable = users.filter((u) => selectedIds.includes(u.id) && !u.isOwner);
    if (deletable.length === 0) return;
    if (!window.confirm(t('common.batchDeleteConfirm', { count: deletable.length }))) return;
    try {
      for (const u of deletable) {
        await request(`/api/users/${u.id}`, { method: 'DELETE' });
      }
      setSelectedIds([]);
      notify(t('common.deleted'), 'success');
      await loadAll();
    } catch (err) {
      notify(err.message, 'error');
    }
  }, [users, selectedIds, request, notify, t, loadAll]);

  useEffect(() => {
    setToolbarContent(
      <TableToolbar
        search={search}
        onSearchChange={setSearch}
        searchWidth={{ xs: 145, sm: 230 }}
        selectedCount={selectedIds.length}
        onBatchDelete={handleBatchDelete}
        leftExtra={
          <ToggleButtonGroup
            size="small"
            exclusive
            value={statusFilter}
            onChange={(_, v) => v && setStatusFilter(v)}
          >
            <ToggleButton value="all">{t('common.all')}</ToggleButton>
            <ToggleButton value="active">{t('users.statusActive')}</ToggleButton>
            <ToggleButton value="archived">
              {t('users.statusArchived')} ({archivedCount})
            </ToggleButton>
          </ToggleButtonGroup>
        }
      >
        {archivedCount > 0 && (
          <Button
            size="small"
            variant="outlined"
            color="error"
            startIcon={<DeleteSweepIcon fontSize="small" />}
            onClick={handlePurgeArchived}
          >
            {t('users.purgeArchived')} ({archivedCount})
          </Button>
        )}

        <Button
          size="small"
          variant="contained"
          startIcon={<PersonAddIcon fontSize="small" />}
          onClick={() => {
            setUsername('');
            setCreateLifetime(true);
            setCreateExpiresStr('');
            setCreateLabels({});
            setSelectedGroupIds([]);
            setCreateOpen(true);
          }}
        >
          {t('users.createUser')}
        </Button>
      </TableToolbar>,
    );
    return () => setToolbarContent(null);
  }, [setToolbarContent, t, search, statusFilter, archivedCount, selectedIds.length, handleBatchDelete, handlePurgeArchived]);

  const handleCreateUser = async () => {
    try {
      const expiresAt = !createLifetime && createExpiresStr ? new Date(createExpiresStr).getTime() : null;
      const res = await request('/api/users', {
        method: 'POST',
        body: {
          username,
          lifetime: createLifetime,
          expiresAt,
          labels: createLabels,
          userGroupIds: selectedGroupIds,
        },
      });
      setCreateOpen(false);
      setCredentialReveal({
        title: t('users.initialPasswordTitle'),
        username: res.user.username,
        initialPassword: res.initialPassword,
      });
      setRevealOpen(true);
      await loadAll();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleOwnerResetUserPassword = async (u) => {
    try {
      const res = await request(`/api/users/${u.id}/reset-password`, { method: 'POST' });
      setCredentialReveal({
        title: t('users.resetPasswordTitle'),
        username: res.username,
        initialPassword: res.initialPassword,
      });
      setRevealOpen(true);
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const openEditOrRestoreDialog = (u, mode) => {
    setEditTarget({ user: u, mode });
    setEditLabels(u.labels || {});
    setEditGroupIds((u.userGroups || []).map((g) => g.id));
    const isPast = u.expiresAt && u.expiresAt <= Date.now();
    if (mode === 'restore' && isPast) {
      setEditLifetime(true);
      setEditExpiresStr('');
    } else {
      setEditLifetime(Boolean(u.lifetime));
      setEditExpiresStr(u.expiresAt ? toDateTimeLocalString(u.expiresAt) : '');
    }
    setEditOpen(true);
  };

  const editWillBeOwner = Boolean(ownerGroupId && editGroupIds.includes(ownerGroupId));

  const handleConfirmEditOrRestore = async () => {
    if (!editTarget) return;
    const { user, mode } = editTarget;
    const expiresAt = !editLifetime && editExpiresStr ? new Date(editExpiresStr).getTime() : null;
    try {
      if (mode === 'restore') {
        await request(`/api/users/${user.id}/restore`, {
          method: 'POST',
          body: { lifetime: editLifetime, expiresAt },
        });
      }
      await request(`/api/users/${user.id}`, {
        method: 'PUT',
        body: {
          labels: editLabels,
          userGroupIds: editGroupIds,
          ...(editWillBeOwner ? {} : { lifetime: editLifetime, expiresAt }),
        },
      });
      setEditOpen(false);
      notify(t('common.saved'), 'success');
      await loadAll();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleArchiveUser = async (u) => {
    try {
      await request(`/api/users/${u.id}/archive`, { method: 'POST' });
      notify(t('users.statusArchived'), 'info');
      await loadAll();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleDeleteUser = async (u) => {
    if (!window.confirm(t('users.purgeOneConfirm', { username: u.username }))) return;
    try {
      await request(`/api/users/${u.id}`, { method: 'DELETE' });
      setSelectedIds((prev) => prev.filter((id) => id !== u.id));
      notify(t('common.deleted'), 'success');
      await loadAll();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const columns = useMemo(
    () => [
      { id: 'username', label: t('auth.username'), weight: 1.7, minWidth: 120, sortable: true },
      {
        id: 'userGroups',
        label: t('users.userGroups'),
        weight: 2.1,
        minWidth: 145,
        render: (u) => (
          <Stack direction="row" spacing={0.5} sx={{ overflow: 'hidden' }}>
            {(u.userGroups || []).length === 0 ? (
              <Typography variant="caption" color="text.disabled">-</Typography>
            ) : (
              u.userGroups.map((ug) => (
                <UserGroupChip key={ug.id} group={ug} />
              ))
            )}
          </Stack>
        ),
      },
      {
        id: 'status',
        label: t('users.status'),
        weight: 0.9,
        minWidth: 90,
        sortable: true,
        render: (u) => (
          <Chip
            size="small"
            variant="outlined"
            color={u.status === 'archived' ? 'warning' : 'success'}
            label={u.status === 'archived' ? t('users.statusArchived') : t('users.statusActive')}
            sx={{ height: 20, fontSize: 11 }}
          />
        ),
      },
      createLabelsColumn(t, setSearch, { weight: 1.8, minWidth: 125 }),
      {
        id: 'expiresAt',
        label: t('common.expiry'),
        weight: 1.5,
        minWidth: 130,
        sortable: true,
        sortValue: (u) => u.expiresAt ?? Number.MAX_SAFE_INTEGER,
        render: (u) => (
          <Typography variant="caption" color="text.secondary">
            {u.isOwner || u.lifetime
              ? t('common.lifetime')
              : new Date(u.expiresAt).toLocaleString()}
          </Typography>
        ),
      },
      {
        id: 'actions',
        label: '',
        weight: 1.2,
        minWidth: 118,
        render: (u) => (
          <Stack direction="row" spacing={0.25} onClick={(e) => e.stopPropagation()}>
            {u.id !== currentUser?.id && (
              <Tooltip title={t('users.resetPassword')}>
                <IconButton size="small" onClick={() => handleOwnerResetUserPassword(u)}>
                  <LockResetIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            )}
            {!u.isOwner &&
              (u.status === 'archived' ? (
                <Tooltip title={t('users.restore')}>
                  <IconButton size="small" color="primary" onClick={() => openEditOrRestoreDialog(u, 'restore')}>
                    <RestoreIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
              ) : (
                <Tooltip title={t('users.archive')}>
                  <IconButton size="small" onClick={() => handleArchiveUser(u)}>
                    <ArchiveIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
              ))}
            {!u.isOwner && (
              <Tooltip title={t('common.delete')}>
                <IconButton size="small" color="error" onClick={() => handleDeleteUser(u)}>
                  <DeleteIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            )}
          </Stack>
        ),
      },
    ],
    [t, currentUser?.id],
  );

  const createWillBeOwner = Boolean(ownerGroupId && selectedGroupIds.includes(ownerGroupId));

  const renderGroupAndExpiryFields = ({
    groupIds,
    onGroupIdsChange,
    willBeOwner,
    lifetime,
    onLifetimeChange,
    expiresStr,
    onExpiresStrChange,
  }) => (
    <>
      <FormControl fullWidth size="small">
        <InputLabel>{t('users.userGroups')}</InputLabel>
        <Select
          multiple
          label={t('users.userGroups')}
          value={groupIds}
          onChange={(e) => onGroupIdsChange(e.target.value)}
          renderValue={(vals) => (
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
              {vals.map((id) => {
                const g = userGroups.find((x) => x.id === id);
                return (
                  <UserGroupChip
                    key={id}
                    group={g || { id, name: id, color: '', isOwnerGroup: false }}
                  />
                );
              })}
            </Box>
          )}
        >
          {userGroups.map((g) => (
            <MenuItem key={g.id} value={g.id}>
              <Stack direction="row" spacing={1} alignItems="center">
                {g.color && (
                  <Box
                    component="span"
                    sx={{
                      width: 9,
                      height: 9,
                      borderRadius: '9999px',
                      bgcolor: g.color,
                      flexShrink: 0,
                    }}
                  />
                )}
                <span>
                  {g.name} {g.isOwnerGroup ? `(${t('userGroups.ownerGroupTag')})` : ''}
                </span>
              </Stack>
            </MenuItem>
          ))}
        </Select>
      </FormControl>

      {!willBeOwner && (
        <>
          <FormControlLabel
            control={
              <Switch size="small" checked={lifetime} onChange={(e) => onLifetimeChange(e.target.checked)} />
            }
            label={t('common.lifetime')}
          />
          {!lifetime && (
            <TextField
              label={t('users.expiresAt')}
              type="datetime-local"
              size="small"
              fullWidth
              required
              slotProps={{ inputLabel: { shrink: true } }}
              value={expiresStr}
              onChange={(e) => onExpiresStrChange(e.target.value)}
            />
          )}
        </>
      )}
    </>
  );

  return (
    <Box sx={{ height: '100%' }}>
      <ResizableTable
        columns={columns}
        rows={filteredUsers}
        emptyText={t('common.empty')}
        selectable
        selectedIds={selectedIds}
        onSelectionChange={setSelectedIds}
        onRowClick={(u) => {
          openEditOrRestoreDialog(u, u.status === 'archived' ? 'restore' : 'edit');
        }}
      />

      <AppDialog open={createOpen} onClose={() => setCreateOpen(false)} maxWidth="sm" fullWidth>
        <DialogHeader title={t('users.createUser')} onClose={() => setCreateOpen(false)} />
        <DialogContent dividers>
          <Stack spacing={2} sx={{ pt: 0.5 }}>
            <PlainHint>{t('users.autoPasswordHint')}</PlainHint>
            <TextField
              label={t('auth.username')}
              size="small"
              fullWidth
              required
              autoComplete="off"
              slotProps={NO_PM_SLOT_PROPS}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
            {renderGroupAndExpiryFields({
              groupIds: selectedGroupIds,
              onGroupIdsChange: setSelectedGroupIds,
              willBeOwner: createWillBeOwner,
              lifetime: createLifetime,
              onLifetimeChange: setCreateLifetime,
              expiresStr: createExpiresStr,
              onExpiresStrChange: setCreateExpiresStr,
            })}
            <Divider />
            <LabelEditor labels={createLabels} onChange={setCreateLabels} allItems={users} />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button
            variant="contained"
            startIcon={<PersonAddIcon />}
            onClick={handleCreateUser}
            disabled={username.trim().length < 2 || (!createWillBeOwner && !createLifetime && !createExpiresStr)}
          >
            {t('common.create')}
          </Button>
        </DialogActions>
      </AppDialog>

      <AppDialog open={revealOpen} onClose={() => setRevealOpen(false)} maxWidth="xs" fullWidth>
        <DialogHeader title={credentialReveal?.title || ''} onClose={() => setRevealOpen(false)} />
        <DialogContent dividers>
          <Stack spacing={1.5}>
            <PlainHint severity="warning">{t('users.passwordRevealHint')}</PlainHint>
            <Typography variant="body2">
              {t('auth.username')}: <strong>{credentialReveal?.username}</strong>
            </Typography>
            <Box
              sx={{
                p: 1.75,
                borderRadius: '16px',
                bgcolor: 'var(--sub-surface-container)',
                border: '1px solid',
                borderColor: 'divider',
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                fontSize: 15,
                fontWeight: 600,
                wordBreak: 'break-all',
                userSelect: 'all',
              }}
            >
              {credentialReveal?.initialPassword}
            </Box>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button
            variant="contained"
            startIcon={<ContentCopyIcon />}
            onClick={() =>
              copyTextWithToast(credentialReveal?.initialPassword || '', notify, t('common.copied'))
            }
          >
            {t('common.copy')}
          </Button>
        </DialogActions>
      </AppDialog>

      {/* Separate `editOpen` boolean prevents exit-animation state flash on Owner accounts */}
      <AppDialog open={editOpen} onClose={() => setEditOpen(false)} maxWidth="sm" fullWidth>
        <DialogHeader
          title={`${editTarget?.mode === 'restore' ? t('users.restoreTitle') : t('users.editUser')}: ${editTarget?.user?.username || ''}`}
          onClose={() => setEditOpen(false)}
        />
        <DialogContent dividers>
          <Stack spacing={2} sx={{ pt: 0.5 }}>
            {renderGroupAndExpiryFields({
              groupIds: editGroupIds,
              onGroupIdsChange: setEditGroupIds,
              willBeOwner: editWillBeOwner,
              lifetime: editLifetime,
              onLifetimeChange: setEditLifetime,
              expiresStr: editExpiresStr,
              onExpiresStrChange: setEditExpiresStr,
            })}
            <Divider />
            <LabelEditor labels={editLabels} onChange={setEditLabels} allItems={users} />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button
            variant="contained"
            startIcon={editTarget?.mode === 'restore' ? <RestoreIcon /> : <SaveIcon />}
            onClick={handleConfirmEditOrRestore}
            disabled={!editWillBeOwner && !editLifetime && !editExpiresStr}
          >
            {editTarget?.mode === 'restore' ? t('users.restore') : t('common.save')}
          </Button>
        </DialogActions>
      </AppDialog>
    </Box>
  );
}
