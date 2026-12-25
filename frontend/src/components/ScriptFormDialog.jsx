import React, { useState, useEffect } from 'react';
import {
  Button,
  DialogActions,
  DialogContent,
  Divider,
  FormControl,
  Grid,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
} from '@mui/material';
import SaveIcon from '@mui/icons-material/Save';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import { useTranslation } from 'react-i18next';
import { useApp } from '../context/AppContext.jsx';
import { NO_PM_SLOT_PROPS } from '../utils/uiHelpers.js';
import AppDialog from './AppDialog.jsx';
import DialogHeader from './DialogHeader.jsx';
import CodeEditor from './CodeEditor.jsx';
import CodeWorkspaceDialog from './CodeWorkspaceDialog.jsx';
import FieldHint from './FieldHint.jsx';
import LabelEditor from './LabelEditor.jsx';
import RemoteCacheFields from './RemoteCacheFields.jsx';

export const SCRIPT_TEMPLATES = {
  request: `export const configure = ({ lib }) => ({
  enable_override: {
    defaultValue: false,
    name: "Enable Override",
    description: "Apply node overrides during conversion",
    requestControl: { enabled: true, query: "override" },
  },
});

export async function produce({ lib, config, user, secret, ua, prev, response, logger }) {
  logger.info("Client UA:", ua.client, ua.versionString);
  const sb = lib.createSingBox();
  const proxies = user.proxies();
  const split = sb.produceSplit(proxies, { enableOverride: config.enable_override });
  response.write(JSON.stringify(split, null, 2), { contentType: "application/json" });
  return split;
}
`,
  node_group: `export default function (nodes, { group, lib, secret, logger }) {
  // return null or remove items from the array to filter out nodes
  return nodes.filter((n) => n && n.name !== "Disable");
}
`,
  node: `export default function (node, { lib, targetPlatform, version, labels, secret, logger }) {
  // Runs cross-platform before conversion & platform-specific overrides.
  // Return updated node object, undefined to keep unchanged, or null to exclude.
  return node;
}
`,
  subscribe: `export default function (content, { lib, platform, response, subscription, logger }) {
  let nodes = [];
  if (platform === "mihomo") {
    const cfg = lib.yaml.safeLoad(content);
    const mihomo = lib.createMihomo();
    nodes = mihomo.parse([...(cfg?.proxies || [])]);
  } else if (platform === "sing-box") {
    const cfg = JSON.parse(content);
    const singbox = lib.createSingBox();
    nodes = singbox.parse([...(cfg?.outbounds || []), ...(cfg?.endpoints || [])]);
  } else {
    nodes = lib.parseNodes(content, { format: platform || "auto" }).nodes || [];
  }
  return nodes.map((n) => {
    if (n.name.includes("HK")) {
      n.nodeMeta.label.Location = "HKG";
    }
    return n;
  });
}
`,
};

/**
 * Reusable Create / Edit Script Dialog supporting all Script Library categories:
 * - `request`: Request Script (`configure` + `produce`)
 * - `node_group`: NodeGroup Filter Script (`export default function (nodes, { group, lib })`)
 * - `node`: Single Node Script (`export default function (node, { lib, targetPlatform, version, labels })`)
 * - `subscribe`: Subscription Source Script (`export default function (content, { lib, platform, response })`)
 */
export default function ScriptFormDialog({
  open,
  onClose,
  editing = null,
  defaultScriptType = 'request',
  lockScriptType = false,
  allScripts = [],
  onSaved,
}) {
  const { t } = useTranslation();
  const { request, notify } = useApp();

  const [name, setName] = useState('');
  const [scriptType, setScriptType] = useState(defaultScriptType || 'request');
  const [description, setDescription] = useState('');
  const [labels, setLabels] = useState({});
  const [sourceType, setSourceType] = useState('inline');
  const [code, setCode] = useState(SCRIPT_TEMPLATES[defaultScriptType] || SCRIPT_TEMPLATES.request);
  const [remoteUrl, setRemoteUrl] = useState('');
  const [cacheEnabled, setCacheEnabled] = useState(true);
  const [cacheTtl, setCacheTtl] = useState(300);
  const [cacheKey, setCacheKey] = useState('');
  const [ideOpen, setIdeOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      const sType = editing.scriptType || defaultScriptType || 'request';
      setName(editing.name || '');
      setScriptType(sType);
      setDescription(editing.description || '');
      setLabels(editing.labels || {});
      setSourceType(editing.sourceType || 'inline');
      setCode(editing.code || SCRIPT_TEMPLATES[sType] || SCRIPT_TEMPLATES.request);
      setRemoteUrl(editing.remoteUrl || '');
      setCacheEnabled(editing.cacheEnabled !== false);
      setCacheTtl(editing.cacheTtl || 300);
      setCacheKey(editing.cacheKey || '');
    } else {
      const sType = defaultScriptType || 'request';
      setName('');
      setScriptType(sType);
      setDescription('');
      setLabels({});
      setSourceType('inline');
      setCode(SCRIPT_TEMPLATES[sType] || SCRIPT_TEMPLATES.request);
      setRemoteUrl('');
      setCacheEnabled(true);
      setCacheTtl(300);
      setCacheKey('');
    }
  }, [open, editing, defaultScriptType]);

  const handleScriptTypeChange = (nextType) => {
    const isUntouched = !code.trim() || Object.values(SCRIPT_TEMPLATES).includes(code);
    setScriptType(nextType);
    if (isUntouched) {
      setCode(SCRIPT_TEMPLATES[nextType] || SCRIPT_TEMPLATES.request);
    }
  };

  const handleSave = async () => {
    try {
      const body = {
        name,
        scriptType,
        description,
        labels,
        sourceType,
        code,
        remoteUrl,
        cacheEnabled,
        cacheTtl: Number(cacheTtl || 300),
        cacheKey,
      };
      const res = editing
        ? await request(`/api/scripts/${editing.id}`, { method: 'PUT', body })
        : await request('/api/scripts', { method: 'POST', body });
      notify(t('common.saved'), 'success');
      if (onSaved) await onSaved(res.script);
      onClose();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const isAnon = Boolean(editing?.isAnonymous);
  const isReadOnly = Boolean(isAnon || (editing && editing.canEdit === false));
  const canSave =
    Boolean(name.trim()) &&
    (sourceType === 'remote' ? Boolean(remoteUrl.trim()) : Boolean(code.trim()));

  const dialogTitle = editing ? t('scripts.editScript') : t('scripts.createScript');

  return (
    <>
      <AppDialog open={open} onClose={onClose} maxWidth="md" fullWidth>
        <DialogHeader title={dialogTitle} onClose={onClose} />
        <DialogContent dividers>
          <Stack spacing={2} sx={{ pt: 0.5 }}>
            <Grid container spacing={1.5}>
              <Grid size={{ xs: 12, sm: 5 }}>
                <TextField
                  label={t('common.name')}
                  size="small"
                  fullWidth
                  required
                  slotProps={NO_PM_SLOT_PROPS}
                  disabled={isReadOnly}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </Grid>
            <Grid size={{ xs: 6, sm: 4 }}>
              <FormControl fullWidth size="small" required disabled={isReadOnly || lockScriptType || Boolean(editing)}>
                <InputLabel>{t('scripts.scriptType')}</InputLabel>
                <Select
                  label={t('scripts.scriptType')}
                  value={scriptType}
                  onChange={(e) => handleScriptTypeChange(e.target.value)}
                >
                  <MenuItem value="request">{t('scripts.typeRequest')}</MenuItem>
                  <MenuItem value="node_group">{t('scripts.typeNodeGroup')}</MenuItem>
                  <MenuItem value="node">{t('scripts.typeNode')}</MenuItem>
                  <MenuItem value="subscribe">{t('scripts.typeSubscribe')}</MenuItem>
                </Select>
              </FormControl>
            </Grid>
            <Grid size={{ xs: 6, sm: 3 }}>
              <FormControl fullWidth size="small" required disabled={isReadOnly}>
                <InputLabel>{t('common.sourceType')}</InputLabel>
                <Select
                  label={t('common.sourceType')}
                  value={sourceType}
                  onChange={(e) => setSourceType(e.target.value)}
                >
                  <MenuItem value="inline">{t('common.inlineSource')}</MenuItem>
                  <MenuItem value="remote">{t('common.remoteSource')}</MenuItem>
                </Select>
              </FormControl>
            </Grid>
          </Grid>

          <TextField
            label={t('common.description')}
            size="small"
            fullWidth
            slotProps={NO_PM_SLOT_PROPS}
            disabled={isReadOnly}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />

          {sourceType === 'remote' ? (
            <RemoteCacheFields
              remoteUrl={remoteUrl}
              onRemoteUrlChange={setRemoteUrl}
              cacheEnabled={cacheEnabled}
              onCacheEnabledChange={setCacheEnabled}
              cacheTtl={cacheTtl}
              onCacheTtlChange={setCacheTtl}
              cacheKey={cacheKey}
              onCacheKeyChange={setCacheKey}
              disabled={isReadOnly}
            />
          ) : (
            <>
              <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1}>
                <FieldHint
                  label={t('scripts.esmTitle')}
                  description={
                    scriptType === 'request'
                      ? t('terms.trustHttp')
                      : scriptType === 'node_group'
                        ? t('scripts.nodeGroupHint')
                        : scriptType === 'subscribe'
                          ? t('scripts.subscribeScriptHint')
                          : t('scripts.nodeScriptHint')
                  }
                />
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<OpenInNewIcon fontSize="small" />}
                  onClick={() => setIdeOpen(true)}
                >
                  {t('scripts.openEditor')}
                </Button>
              </Stack>
              <CodeEditor
                value={code}
                onChange={setCode}
                language="javascript"
                ideKind={scriptType}
                readOnly={isReadOnly}
              />
            </>
          )}

          {!isAnon && (
            <>
              <Divider />
              <LabelEditor labels={labels} onChange={setLabels} allItems={allScripts} disabled={isReadOnly} />
            </>
          )}
        </Stack>
      </DialogContent>
        {!isReadOnly && (
          <DialogActions>
            <Button variant="contained" startIcon={<SaveIcon />} onClick={handleSave} disabled={!canSave}>
              {t('common.save')}
            </Button>
          </DialogActions>
        )}
      </AppDialog>

      <CodeWorkspaceDialog
        open={ideOpen}
        onClose={() => setIdeOpen(false)}
        mode="script"
        kind={scriptType}
        language="javascript"
        value={code}
        defaultTemplate={SCRIPT_TEMPLATES[scriptType] || SCRIPT_TEMPLATES.request}
        title={name ? `${dialogTitle} · ${name}` : dialogTitle}
        readOnly={isReadOnly}
        onApply={setCode}
      />
    </>
  );
}
