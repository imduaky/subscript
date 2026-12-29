import React from 'react';
import {
  Box,
  Button,
  Checkbox,
  Chip,
  FormControl,
  FormControlLabel,
  Grid,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import { useTranslation } from 'react-i18next';
import { NO_PM_SLOT_PROPS } from '../../utils/uiHelpers.js';
import FieldHint from '../FieldHint.jsx';
import PasswordHoverField from '../PasswordHoverField.jsx';
import CommaListField from './CommaListField.jsx';
import { defaultWireGuardPeer, parseMemberKey } from './nodeFormUtils.js';

/**
 * Protocol-driven basic fields renderer (including WireGuard Peers, Shadowsocks 2022 user password,
 * strategy node member chips, and standard typed inputs).
 */
export default function NodeProtocolFields({
  spec,
  draft,
  updateConfig,
  selectedMemberKeys,
  memberBubbleItems,
  onOpenMemberPicker,
}) {
  const { t } = useTranslation();

  if (!spec.fields || spec.fields.length === 0) return null;

  return (
    <Box>
      <Typography
        variant="caption"
        color="text.secondary"
        sx={{ mb: 1, display: 'block', fontWeight: 600 }}
      >
        {t('nodes.basicFields')}
      </Typography>
      <Grid container spacing={1.5}>
        {spec.fields.map((field) => {
          const colSize = { xs: 12, sm: field.grid || 6 };
          const fieldLabel = field.label || field.key;

          if (field.type === 'wireguard_peers') {
            const peers =
              Array.isArray(draft.config.peers) && draft.config.peers.length > 0
                ? draft.config.peers
                : [defaultWireGuardPeer()];
            const updatePeer = (idx, key, val) => {
              updateConfig(
                'peers',
                peers.map((p, i) => (i === idx ? { ...p, [key]: val } : p)),
              );
            };
            return (
              <Grid key={field.key} size={12}>
                <Stack spacing={1.5}>
                  <Stack direction="row" justifyContent="space-between" alignItems="center">
                    <Typography variant="subtitle2">{t('nodes.wireguardPeers')}</Typography>
                    <Button
                      size="small"
                      startIcon={<AddIcon />}
                      onClick={() => updateConfig('peers', [...peers, defaultWireGuardPeer()])}
                    >
                      {t('nodes.addPeer')}
                    </Button>
                  </Stack>
                  {peers.map((peer, idx) => (
                    <Box
                      key={peer._uid || idx}
                      sx={{
                        p: 1.75,
                        borderRadius: '16px',
                        border: '1px solid',
                        borderColor: 'divider',
                        bgcolor: 'var(--sub-surface-low)',
                      }}
                    >
                      <Stack
                        direction="row"
                        justifyContent="space-between"
                        alignItems="center"
                        sx={{ mb: 1 }}
                      >
                        <Typography variant="caption" fontWeight={600}>
                          {t('nodes.peerTitle', { index: idx + 1 })}
                        </Typography>
                        {peers.length > 1 && (
                          <IconButton
                            size="small"
                            color="error"
                            onClick={() =>
                              updateConfig(
                                'peers',
                                peers.filter((_, i) => i !== idx),
                              )
                            }
                          >
                            <DeleteIcon fontSize="small" />
                          </IconButton>
                        )}
                      </Stack>
                      <Grid container spacing={1.5}>
                        <Grid size={{ xs: 12, sm: 8 }}>
                          <TextField
                            fullWidth
                            size="small"
                            required
                            label="address"
                            slotProps={NO_PM_SLOT_PROPS}
                            value={peer.address || ''}
                            onChange={(e) => updatePeer(idx, 'address', e.target.value)}
                          />
                        </Grid>
                        <Grid size={{ xs: 12, sm: 4 }}>
                          <TextField
                            fullWidth
                            size="small"
                            required
                            type="number"
                            label="port"
                            slotProps={NO_PM_SLOT_PROPS}
                            value={peer.port ?? 51820}
                            onChange={(e) => updatePeer(idx, 'port', Number(e.target.value))}
                          />
                        </Grid>
                        <Grid size={{ xs: 12, sm: 6 }}>
                          <TextField
                            fullWidth
                            size="small"
                            required
                            label="public_key"
                            slotProps={NO_PM_SLOT_PROPS}
                            value={peer.public_key || ''}
                            onChange={(e) => updatePeer(idx, 'public_key', e.target.value)}
                          />
                        </Grid>
                        <Grid size={{ xs: 12, sm: 6 }}>
                          <PasswordHoverField
                            label="pre_shared_key"
                            value={peer.pre_shared_key || ''}
                            onChange={(e) => updatePeer(idx, 'pre_shared_key', e.target.value)}
                          />
                        </Grid>
                        <Grid size={{ xs: 12, sm: 6 }}>
                          <CommaListField
                            label="allowed_ips"
                            value={peer.allowed_ips}
                            onChange={(list) => updatePeer(idx, 'allowed_ips', list)}
                          />
                        </Grid>
                        <Grid size={{ xs: 6, sm: 3 }}>
                          <TextField
                            fullWidth
                            size="small"
                            type="number"
                            label="keepalive (s)"
                            slotProps={NO_PM_SLOT_PROPS}
                            value={peer.persistent_keepalive_interval ?? ''}
                            onChange={(e) =>
                              updatePeer(
                                idx,
                                'persistent_keepalive_interval',
                                e.target.value ? Number(e.target.value) : '',
                              )
                            }
                          />
                        </Grid>
                        <Grid size={{ xs: 6, sm: 3 }}>
                          <TextField
                            fullWidth
                            size="small"
                            label="reserved"
                            slotProps={NO_PM_SLOT_PROPS}
                            value={peer.reserved || ''}
                            onChange={(e) => updatePeer(idx, 'reserved', e.target.value)}
                          />
                        </Grid>
                      </Grid>
                    </Box>
                  ))}
                </Stack>
              </Grid>
            );
          }

          if (field.type === 'optional_password') {
            const enabled = Boolean(draft.config[field.toggleKey]);
            return (
              <Grid key={field.key} size={colSize}>
                <Stack direction="row" spacing={1} alignItems="center">
                  <FormControlLabel
                    control={
                      <Checkbox
                        size="small"
                        checked={enabled}
                        onChange={(e) => updateConfig(field.toggleKey, e.target.checked)}
                      />
                    }
                    label={
                      <FieldHint
                        label={t('nodes.secondaryPassword')}
                        description={t('terms.secondaryPassword')}
                      />
                    }
                    sx={{ mr: 0 }}
                  />
                </Stack>
                {enabled && (
                  <PasswordHoverField
                    label={field.key}
                    value={draft.config[field.key] ?? ''}
                    onChange={(e) => updateConfig(field.key, e.target.value)}
                    sx={{ mt: 0.5 }}
                  />
                )}
              </Grid>
            );
          }

          if (field.type === 'password') {
            return (
              <Grid key={field.key} size={colSize}>
                <PasswordHoverField
                  required={Boolean(field.required)}
                  label={fieldLabel}
                  value={draft.config[field.key] ?? ''}
                  onChange={(e) => updateConfig(field.key, e.target.value)}
                />
              </Grid>
            );
          }

          if (field.type === 'boolean') {
            return (
              <Grid key={field.key} size={colSize}>
                <FormControlLabel
                  control={
                    <Switch
                      size="small"
                      checked={Boolean(draft.config[field.key] ?? field.defaultValue)}
                      onChange={(e) => updateConfig(field.key, e.target.checked)}
                    />
                  }
                  label={fieldLabel}
                />
              </Grid>
            );
          }

          if (field.type === 'select') {
            return (
              <Grid key={field.key} size={colSize}>
                <FormControl fullWidth size="small" required={Boolean(field.required)}>
                  <InputLabel>{fieldLabel}</InputLabel>
                  <Select
                    label={fieldLabel}
                    value={draft.config[field.key] ?? field.defaultValue ?? ''}
                    onChange={(e) => updateConfig(field.key, e.target.value)}
                  >
                    {field.options.map((opt) => (
                      <MenuItem key={String(opt)} value={opt}>
                        {opt === '' ? t('common.defaultOption') : String(opt)}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
              </Grid>
            );
          }

          if (field.type === 'member_list') {
            return (
              <Grid key={field.key} size={12}>
                <Stack spacing={1}>
                  <Stack direction="row" justifyContent="space-between" alignItems="center">
                    <FieldHint
                      label={t('nodes.members')}
                      description={
                        draft.type === 'selector' ? t('terms.selector') : t('terms.urltest')
                      }
                    />
                    <Button size="small" variant="outlined" onClick={onOpenMemberPicker}>
                      {t('nodes.pickMembers')} ({selectedMemberKeys.length})
                    </Button>
                  </Stack>
                  <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
                    {selectedMemberKeys.map((val) => {
                      const found = memberBubbleItems.find((o) => o.id === val);
                      return (
                        <Chip
                          key={val}
                          size="small"
                          label={found?.label || val}
                          onDelete={() => {
                            const next = selectedMemberKeys
                              .filter((x) => x !== val)
                              .map(parseMemberKey);
                            updateConfig('members', next);
                          }}
                        />
                      );
                    })}
                  </Box>
                </Stack>
              </Grid>
            );
          }

          if (field.type === 'string_list') {
            return (
              <Grid key={field.key} size={colSize}>
                <CommaListField
                  required={Boolean(field.required)}
                  label={fieldLabel}
                  value={draft.config[field.key]}
                  onChange={(list) => updateConfig(field.key, list)}
                />
              </Grid>
            );
          }

          return (
            <Grid key={field.key} size={colSize}>
              <TextField
                fullWidth
                size="small"
                required={Boolean(field.required)}
                type={field.type === 'number' ? 'number' : 'text'}
                multiline={field.type === 'multiline'}
                minRows={field.type === 'multiline' ? 3 : undefined}
                label={fieldLabel}
                slotProps={NO_PM_SLOT_PROPS}
                value={draft.config[field.key] ?? ''}
                onChange={(e) => updateConfig(field.key, e.target.value)}
              />
            </Grid>
          );
        })}
      </Grid>
    </Box>
  );
}
