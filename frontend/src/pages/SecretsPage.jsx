import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Box,
  Button,
  DialogActions,
  DialogContent,
  Divider,
  IconButton,
  Stack,
  TextField,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import SaveIcon from '@mui/icons-material/Save';
import { useTranslation } from 'react-i18next';
import { filterByQuery, sortItemsByLabels } from '@subscript/core';
import { useApp } from '../context/AppContext.jsx';
import AppDialog from '../components/AppDialog.jsx';
import ResizableTable from '../components/ResizableTable.jsx';
import PlainHint from '../components/PlainHint.jsx';
import PasswordHoverField from '../components/PasswordHoverField.jsx';
import DialogHeader from '../components/DialogHeader.jsx';
import LabelEditor from '../components/LabelEditor.jsx';
import TableToolbar from '../components/TableToolbar.jsx';
import { ScopeChip, createLabelsColumn } from '../components/ResourceChips.jsx';

export default function SecretsPage() {
  const { t } = useTranslation();
  const { request, notify, setToolbarContent } = useApp();

  const [secrets, setSecrets] = useState([]);
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState([]);

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [keyName, setKeyName] = useState('');
  const [value, setValue] = useState('');
  const [description, setDescription] = useState('');
  const [labels, setLabels] = useState({});

  const loadSecrets = useCallback(async () => {
    try {
      const res = await request('/api/secrets');
      setSecrets(res.secrets || []);
    } catch (err) {
      notify(err.message, 'error');
    }
  }, [request, notify]);

  useEffect(() => {
    loadSecrets();
  }, [loadSecrets]);

  const filteredSecrets = useMemo(
    () => sortItemsByLabels(filterByQuery(secrets, search)),
    [secrets, search],
  );

  const openCreate = useCallback(() => {
    setEditing(null);
    setKeyName('');
    setValue('');
    setDescription('');
    setLabels({});
    setOpen(true);
  }, []);

  const openEdit = (item) => {
    setEditing(item);
    setKeyName(item.keyName);
    setValue('');
    setDescription(item.description || '');
    setLabels(item.labels || {});
    setOpen(true);
  };

  const handleBatchDelete = useCallback(async () => {
    if (selectedIds.length === 0) return;
    if (!window.confirm(t('common.batchDeleteConfirm', { count: selectedIds.length }))) return;
    try {
      for (const id of selectedIds) {
        await request(`/api/secrets/${id}`, { method: 'DELETE' });
      }
      setSelectedIds([]);
      notify(t('common.deleted'), 'success');
      await loadSecrets();
    } catch (err) {
      notify(err.message, 'error');
    }
  }, [selectedIds, request, notify, t, loadSecrets]);

  useEffect(() => {
    setToolbarContent(
      <TableToolbar
        search={search}
        onSearchChange={setSearch}
        selectedCount={selectedIds.length}
        onBatchDelete={handleBatchDelete}
      >
        <Button size="small" variant="contained" startIcon={<AddIcon fontSize="small" />} onClick={openCreate}>
          {t('secrets.createSecret')}
        </Button>
      </TableToolbar>,
    );
    return () => setToolbarContent(null);
  }, [setToolbarContent, t, search, selectedIds.length, handleBatchDelete, openCreate]);

  const handleSave = async () => {
    try {
      if (editing) {
        await request(`/api/secrets/${editing.id}`, {
          method: 'PUT',
          body: { description, labels, ...(value ? { value } : {}) },
        });
      } else {
        await request('/api/secrets', {
          method: 'POST',
          body: { keyName, value, description, labels },
        });
      }
      setOpen(false);
      notify(t('common.saved'), 'success');
      await loadSecrets();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleDelete = useCallback(
    async (item) => {
      try {
        await request(`/api/secrets/${item.id}`, { method: 'DELETE' });
        setSelectedIds((prev) => prev.filter((id) => id !== item.id));
        notify(t('common.deleted'), 'success');
        await loadSecrets();
      } catch (err) {
        notify(err.message, 'error');
      }
    },
    [request, notify, t, loadSecrets],
  );

  const columns = useMemo(
    () => [
      {
        id: 'keyName',
        label: t('secrets.keyName'),
        weight: 1.8,
        minWidth: 145,
        sortable: true,
        render: (s) => <Box sx={{ fontFamily: 'monospace', fontWeight: 600 }}>{s.keyName}</Box>,
      },
      createLabelsColumn(t, setSearch),
      { id: 'description', label: t('common.description'), weight: 2.5, minWidth: 150 },
      {
        id: 'scope',
        label: t('common.scope'),
        weight: 0.9,
        minWidth: 85,
        render: (s) => <ScopeChip isPrivate={s.isPrivate} />,
      },
      {
        id: 'actions',
        label: '',
        weight: 0.4,
        minWidth: 50,
        defaultWidth: 56,
        render: (s) => (
          <IconButton
            size="small"
            color="error"
            onClick={(e) => {
              e.stopPropagation();
              handleDelete(s);
            }}
          >
            <DeleteIcon fontSize="small" />
          </IconButton>
        ),
      },
    ],
    [t, handleDelete],
  );

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <Box sx={{ px: 2, py: 0.75, borderBottom: '1px solid', borderColor: 'divider' }}>
        <PlainHint>{t('secrets.subtitle')}</PlainHint>
      </Box>
      <Box sx={{ flex: 1, minHeight: 0 }}>
        <ResizableTable
          columns={columns}
          rows={filteredSecrets}
          emptyText={t('common.empty')}
          selectable
          selectedIds={selectedIds}
          onSelectionChange={setSelectedIds}
          onRowClick={openEdit}
        />
      </Box>

      <AppDialog open={open} onClose={() => setOpen(false)} maxWidth="sm" fullWidth>
        <DialogHeader
          title={editing ? t('secrets.editSecret') : t('secrets.createSecret')}
          onClose={() => setOpen(false)}
        />
        <DialogContent dividers>
          <Stack spacing={2} sx={{ pt: 0.5 }}>
            <TextField
              label={t('secrets.keyName')}
              size="small"
              fullWidth
              required
              disabled={Boolean(editing)}
              autoComplete="off"
              value={keyName}
              onChange={(e) => setKeyName(e.target.value)}
            />
            <PasswordHoverField
              label={editing ? t('secrets.valueOptionalRotate') : t('secrets.value')}
              required={!editing}
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
            <TextField
              label={t('common.description')}
              size="small"
              fullWidth
              autoComplete="off"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
            <Divider />
            <LabelEditor labels={labels} onChange={setLabels} allItems={secrets} />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button
            variant="contained"
            startIcon={<SaveIcon />}
            onClick={handleSave}
            disabled={!keyName.trim() || (!editing && !value)}
          >
            {t('common.save')}
          </Button>
        </DialogActions>
      </AppDialog>
    </Box>
  );
}
