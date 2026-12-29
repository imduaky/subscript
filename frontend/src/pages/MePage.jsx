import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Avatar,
  Box,
  Button,
  ButtonBase,
  Chip,
  CircularProgress,
  IconButton,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import HubIcon from '@mui/icons-material/Hub';
import FolderCopyIcon from '@mui/icons-material/FolderCopy';
import RssFeedIcon from '@mui/icons-material/RssFeed';
import AccountTreeIcon from '@mui/icons-material/AccountTree';
import LinkIcon from '@mui/icons-material/Link';
import CodeIcon from '@mui/icons-material/Code';
import TuneIcon from '@mui/icons-material/Tune';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import ScheduleIcon from '@mui/icons-material/Schedule';
import VerifiedUserIcon from '@mui/icons-material/VerifiedUser';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { NODE_TYPE_SPECS, getSortedLabelEntries } from '@subscript/core';
import { useApp } from '../context/AppContext.jsx';
import { buildApiUrl } from '../services/api.js';
import { copyTextWithToast } from '../utils/uiHelpers.js';
import { ScopeChip } from '../components/ResourceChips.jsx';
import { UserGroupChip } from '../components/UserGroupChip.jsx';

/**
 * Personal account & accessible-resource overview page (`/me`) under the System menu.
 * Available to both regular users and Owner administrators in backend mode.
 */
export default function MePage() {
  const { t } = useTranslation();
  const theme = useTheme();
  const navigate = useNavigate();
  const { user, backendUrl, request, notify, setToolbarContent } = useApp();

  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState(user);
  const [nodes, setNodes] = useState([]);
  const [groups, setGroups] = useState([]);
  const [sources, setSources] = useState([]);
  const [pipelines, setPipelines] = useState([]);
  const [links, setLinks] = useState([]);
  const [scripts, setScripts] = useState([]);
  const [overrides, setOverrides] = useState([]);

  const loadProfileData = useCallback(async () => {
    setLoading(true);
    try {
      const [meRes, nRes, gRes, srcRes, pRes, lRes, scRes, ovRes] = await Promise.all([
        request('/api/auth/me'),
        request('/api/nodes'),
        request('/api/groups'),
        request('/api/sources'),
        request('/api/pipelines'),
        request('/api/subscriptions'),
        request('/api/scripts'),
        request('/api/overrides'),
      ]);
      if (meRes?.user) setProfile(meRes.user);
      setNodes(nRes.nodes || []);
      setGroups(gRes.groups || []);
      setSources(srcRes.sources || []);
      setPipelines(pRes.pipelines || []);
      setLinks(lRes.links || []);
      setScripts(scRes.scripts || []);
      setOverrides(ovRes.overrides || []);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [request, notify]);

  useEffect(() => {
    loadProfileData();
  }, [loadProfileData]);

  useEffect(() => {
    setToolbarContent(
      <Stack direction="row" spacing={1} alignItems="center" sx={{ width: '100%' }}>
        <Typography variant="subtitle2" fontWeight={600}>
          {t('me.title')}
        </Typography>
      </Stack>,
    );
    return () => setToolbarContent(null);
  }, [setToolbarContent, t]);

  const effectiveUser = profile || user;
  const isLifetime = Boolean(effectiveUser?.isOwner || effectiveUser?.lifetime || !effectiveUser?.expiresAt);

  const expiryStatus = useMemo(() => {
    if (isLifetime) {
      return { label: t('common.lifetime'), color: 'success', detail: '' };
    }
    const ts = Number(effectiveUser.expiresAt);
    const diffMs = ts - Date.now();
    const dateStr = new Date(ts).toLocaleString();
    if (diffMs <= 0) {
      return { label: t('me.expired'), color: 'error', detail: dateStr };
    }
    const days = Math.floor(diffMs / 86400000);
    if (days >= 1) {
      return {
        label: t('me.remainingDays', { days }),
        color: days <= 7 ? 'warning' : 'primary',
        detail: dateStr,
      };
    }
    return { label: t('me.remainingHours'), color: 'warning', detail: dateStr };
  }, [isLifetime, effectiveUser, t]);

  const resourceStats = useMemo(() => {
    const splitScope = (arr) => {
      const privateCount = arr.filter((x) => x.isPrivate).length;
      return { total: arr.length, privateCount, globalCount: arr.length - privateCount };
    };
    return [
      {
        key: 'nodes',
        label: t('nav.nodes'),
        path: '/nodes',
        icon: <HubIcon fontSize="small" />,
        ...splitScope(nodes),
        showBreakdown: true,
      },
      {
        key: 'groups',
        label: t('nav.groups'),
        path: '/groups',
        icon: <FolderCopyIcon fontSize="small" />,
        ...splitScope(groups),
        showBreakdown: true,
      },
      {
        key: 'sources',
        label: t('nav.sources'),
        path: '/sources',
        icon: <RssFeedIcon fontSize="small" />,
        ...splitScope(sources),
        showBreakdown: true,
      },
      {
        key: 'pipelines',
        label: t('nav.pipelines'),
        path: '/pipelines',
        icon: <AccountTreeIcon fontSize="small" />,
        ...splitScope(pipelines),
        showBreakdown: true,
      },
      {
        key: 'subscriptions',
        label: t('nav.subscriptions'),
        path: '/subscriptions',
        icon: <LinkIcon fontSize="small" />,
        total: links.length,
        showBreakdown: false,
      },
      {
        key: 'scripts',
        label: t('nav.scripts'),
        path: '/scripts/request',
        icon: <CodeIcon fontSize="small" />,
        ...splitScope(scripts),
        showBreakdown: true,
      },
      {
        key: 'overrides',
        label: t('nav.overrides'),
        path: '/overrides',
        icon: <TuneIcon fontSize="small" />,
        ...splitScope(overrides),
        showBreakdown: true,
      },
    ];
  }, [t, nodes, groups, sources, pipelines, links, scripts, overrides]);

  const buildFullSubUrl = (token) => {
    const rel = buildApiUrl(backendUrl, `/s/${token}`);
    if (/^https?:\/\//i.test(rel)) return rel;
    return `${window.location.origin}${rel}`;
  };

  const bubbleSx = {
    p: 3,
    borderRadius: '26px',
    bgcolor: 'var(--sub-card-bg)',
    boxShadow: 'var(--sub-card-shadow)',
    minWidth: 0,
  };

  if (loading && !effectiveUser) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
        <CircularProgress size={28} />
      </Box>
    );
  }

  const labelEntries = getSortedLabelEntries(effectiveUser?.labels || {});

  return (
    <Box sx={{ width: '100%', maxWidth: 1420, mx: 'auto', py: 0.5, pb: 2 }}>
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', lg: 'repeat(2, minmax(0, 1fr))' },
          gap: 2.25,
          alignItems: 'start',
        }}
      >
        {/* Bubble 1: Account Profile & Expiration Validity */}
        <Box sx={bubbleSx}>
          <Stack direction="row" spacing={2} alignItems="center" sx={{ mb: 2.25 }}>
            <Avatar
              sx={{
                width: 52,
                height: 52,
                bgcolor: theme.md3.primaryContainer,
                color: theme.md3.onPrimaryContainer,
                fontWeight: 700,
                fontSize: '1.25rem',
              }}
            >
              {(effectiveUser?.username || '?').slice(0, 1).toUpperCase()}
            </Avatar>
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                <Typography variant="h6" noWrap>
                  {effectiveUser?.username}
                </Typography>
                <Chip
                  size="small"
                  color={effectiveUser?.isOwner ? 'primary' : 'default'}
                  icon={<VerifiedUserIcon sx={{ fontSize: 14 }} />}
                  label={effectiveUser?.isOwner ? t('app.ownerRole') : t('app.userRole')}
                />
              </Stack>
              {effectiveUser?.createdAt && (
                <Typography variant="caption" color="text.secondary">
                  {t('me.createdAt')}: {new Date(effectiveUser.createdAt).toLocaleString()}
                </Typography>
              )}
            </Box>
          </Stack>

          <Stack spacing={1.5}>
            {/* Validity / Expiry Pill Box */}
            <Box
              sx={{
                p: 1.75,
                borderRadius: '18px',
                bgcolor: theme.md3.surfaceLow,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 1,
              }}
            >
              <Stack direction="row" spacing={1} alignItems="center">
                <ScheduleIcon fontSize="small" color="primary" />
                <Box>
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                    {t('common.expiry')}
                  </Typography>
                  <Typography variant="body2" fontWeight={600}>
                    {expiryStatus.detail || expiryStatus.label}
                  </Typography>
                </Box>
              </Stack>
              <Chip size="small" color={expiryStatus.color} label={expiryStatus.label} />
            </Box>

            {/* User Groups */}
            <Box sx={{ p: 1.75, borderRadius: '18px', bgcolor: theme.md3.surfaceLow }}>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
                {t('users.userGroups')}
              </Typography>
              {(effectiveUser?.userGroups || []).length === 0 ? (
                <Typography variant="body2" color="text.secondary">
                  {t('me.noGroups')}
                </Typography>
              ) : (
                <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
                  {effectiveUser.userGroups.map((ug) => (
                    <UserGroupChip key={ug.id} group={ug} compact={false} sx={{ height: 26 }} />
                  ))}
                </Stack>
              )}
            </Box>

            {/* User Labels */}
            {labelEntries.length > 0 && (
              <Box sx={{ p: 1.75, borderRadius: '18px', bgcolor: theme.md3.surfaceLow }}>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
                  {t('common.labels')}
                </Typography>
                <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
                  {labelEntries.map(([k, v]) => (
                    <Chip key={k} size="small" variant="outlined" label={v ? `${k}=${v}` : k} />
                  ))}
                </Stack>
              </Box>
            )}
          </Stack>
        </Box>

        {/* Bubble 2: Accessible Resources Summary */}
        <Box sx={bubbleSx}>
          <Typography variant="subtitle1" fontWeight={600} sx={{ mb: 1.75 }}>
            {t('me.resourcesSection')}
          </Typography>
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: 'repeat(3, minmax(0, 1fr))' },
              gap: 1.25,
            }}
          >
            {resourceStats.map((stat) => (
              <ButtonBase
                key={stat.key}
                onClick={() => navigate(stat.path)}
                sx={{
                  p: 1.75,
                  borderRadius: '20px',
                  bgcolor: theme.md3.surfaceLow,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'flex-start',
                  textAlign: 'left',
                  gap: 0.5,
                  transition: 'background-color 160ms ease, transform 140ms ease',
                  '&:hover': {
                    bgcolor: theme.md3.surfaceContainer,
                    transform: 'translateY(-1px)',
                  },
                }}
              >
                <Box sx={{ color: 'primary.main', display: 'flex', alignItems: 'center', gap: 0.75 }}>
                  {stat.icon}
                  <Typography variant="caption" color="text.secondary" fontWeight={600}>
                    {stat.label}
                  </Typography>
                </Box>
                <Typography variant="h5" fontWeight={700}>
                  {stat.total}
                </Typography>
                {stat.showBreakdown && (
                  <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.7rem' }}>
                    {t('me.scopeBreakdown', {
                      privateCount: stat.privateCount,
                      globalCount: stat.globalCount,
                    })}
                  </Typography>
                )}
              </ButtonBase>
            ))}
          </Box>
        </Box>

        {/* Bubble 3: Accessible Nodes */}
        <Box sx={bubbleSx}>
          <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
            <Typography variant="subtitle1" fontWeight={600}>
              {t('me.myNodesSection')} ({nodes.length})
            </Typography>
            <Button
              size="small"
              endIcon={<ArrowForwardIcon fontSize="small" />}
              onClick={() => navigate('/nodes')}
            >
              {t('me.viewAll')}
            </Button>
          </Stack>
          {nodes.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              {t('me.noNodes')}
            </Typography>
          ) : (
            <Stack spacing={0.9}>
              {nodes.slice(0, 12).map((n) => (
                <Stack
                  key={n.id}
                  direction="row"
                  spacing={1}
                  alignItems="center"
                  justifyContent="space-between"
                  sx={{
                    px: 1.5,
                    py: 1,
                    borderRadius: '16px',
                    bgcolor: theme.md3.surfaceLow,
                  }}
                >
                  <Stack direction="row" spacing={1} alignItems="center" sx={{ minWidth: 0 }}>
                    <Typography variant="body2" fontWeight={600} noWrap>
                      {n.name}
                    </Typography>
                    <ScopeChip isPrivate={n.isPrivate} compact />
                  </Stack>
                  <Chip
                    size="small"
                    variant="outlined"
                    label={NODE_TYPE_SPECS[n.type]?.label || n.type}
                    sx={{ height: 21, fontSize: 11, flexShrink: 0 }}
                  />
                </Stack>
              ))}
            </Stack>
          )}
        </Box>

        {/* Bubble 4: My Subscription Links & Accessible Node Groups */}
        <Box sx={bubbleSx}>
          <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
            <Typography variant="subtitle1" fontWeight={600}>
              {t('me.myLinksSection')} ({links.length})
            </Typography>
            <Button
              size="small"
              endIcon={<ArrowForwardIcon fontSize="small" />}
              onClick={() => navigate('/subscriptions')}
            >
              {t('me.viewAll')}
            </Button>
          </Stack>

          {links.length === 0 ? (
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              {t('me.noLinks')}
            </Typography>
          ) : (
            <Stack spacing={0.9} sx={{ mb: 2.25 }}>
              {links.slice(0, 8).map((link) => (
                <Stack
                  key={link.id}
                  direction="row"
                  spacing={1}
                  alignItems="center"
                  justifyContent="space-between"
                  sx={{
                    px: 1.5,
                    py: 1,
                    borderRadius: '16px',
                    bgcolor: theme.md3.surfaceLow,
                  }}
                >
                  <Stack direction="row" spacing={1} alignItems="center" sx={{ minWidth: 0 }}>
                    <Typography variant="body2" fontWeight={600} noWrap>
                      {link.name}
                    </Typography>
                    <Chip
                      size="small"
                      color={link.enabled ? 'success' : 'default'}
                      variant="outlined"
                      label={link.enabled ? t('common.enabled') : t('common.disabledOption')}
                      sx={{ height: 20, fontSize: 10.5 }}
                    />
                  </Stack>
                  <Stack direction="row" spacing={0.5} alignItems="center" sx={{ flexShrink: 0 }}>
                    <Typography variant="caption" color="text.secondary">
                      {link.maxUses
                        ? t('subscriptions.usage', { used: link.usedCount, max: link.maxUses })
                        : `${link.usedCount} / ${t('subscriptions.unlimited')}`}
                    </Typography>
                    <Tooltip title={t('subscriptions.copyUrl')}>
                      <IconButton
                        size="small"
                        color="primary"
                        onClick={() =>
                          copyTextWithToast(buildFullSubUrl(link.token), notify, t('common.copied'))
                        }
                      >
                        <ContentCopyIcon sx={{ fontSize: 15 }} />
                      </IconButton>
                    </Tooltip>
                  </Stack>
                </Stack>
              ))}
            </Stack>
          )}

          {groups.length > 0 && (
            <>
              <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.25 }}>
                <Typography variant="subtitle2" fontWeight={600}>
                  {t('me.myGroupsSection')} ({groups.length})
                </Typography>
                <Button
                  size="small"
                  endIcon={<ArrowForwardIcon fontSize="small" />}
                  onClick={() => navigate('/groups')}
                >
                  {t('me.viewAll')}
                </Button>
              </Stack>
              <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
                {groups.slice(0, 14).map((g) => (
                  <Chip
                    key={g.id}
                    size="small"
                    variant="outlined"
                    label={g.name}
                    onClick={() => navigate('/groups')}
                  />
                ))}
              </Stack>
            </>
          )}
        </Box>
      </Box>
    </Box>
  );
}
