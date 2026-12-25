/**
 * Shared TextField slotProps that suppress password-manager autofill popups on non-auth inputs.
 */
export const NO_PM_SLOT_PROPS = {
  htmlInput: {
    autoComplete: 'off',
    'data-1p-ignore': 'true',
    'data-lpignore': 'true',
    'data-bwignore': 'true',
  },
};

/**
 * Resolve a string or `{ 'zh-CN': ..., 'en-US': ... }` localized descriptor for the active language.
 */
export function resolveLocalizedText(val, lang) {
  if (!val) return '';
  if (typeof val === 'object') {
    return val[lang] || val['zh-CN'] || val['en-US'] || Object.values(val)[0] || '';
  }
  return String(val);
}

/**
 * Format an epoch millisecond timestamp for `<input type="datetime-local" />`.
 */
export function toDateTimeLocalString(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Normalize a platform override binding (`string | string[] | { overrideIds, pipelineIds }`).
 */
export function extractOverrideBinding(raw) {
  if (!raw) return { overrideIds: [], pipelineIds: [] };
  if (typeof raw === 'string') return { overrideIds: [raw], pipelineIds: [] };
  if (Array.isArray(raw)) {
    return { overrideIds: raw.filter((x) => typeof x === 'string'), pipelineIds: [] };
  }
  if (typeof raw === 'object') {
    return {
      overrideIds: Array.isArray(raw.overrideIds) ? raw.overrideIds : [],
      pipelineIds: Array.isArray(raw.pipelineIds) ? raw.pipelineIds : [],
    };
  }
  return { overrideIds: [], pipelineIds: [] };
}

/**
 * Copy text to clipboard safely and display a toast notification.
 */
export async function copyTextWithToast(text, notify, copiedMessage) {
  try {
    await navigator.clipboard.writeText(String(text || ''));
    notify(copiedMessage, 'success');
  } catch (err) {
    notify(err?.message || 'Clipboard copy failed', 'error');
  }
}
