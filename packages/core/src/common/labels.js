/**
 * Unified Search & Kubernetes-style Label Query Engine.
 *
 * Strict Kubernetes Label Validation:
 * - Key: optional DNS subdomain prefix (<= 253 chars, lowercase [a-z0-9.-]) + `/` +
 *   name (1-63 chars, `[A-Za-z0-9]([A-Za-z0-9._-]{0,61}[A-Za-z0-9])?`). No spaces allowed.
 * - Value: empty string `""` OR 1-63 chars matching `[A-Za-z0-9]([A-Za-z0-9._-]{0,61}[A-Za-z0-9])?`.
 *   No spaces allowed.
 * - Storage & Normalization: keys are always stored sorted in ascending lexicographical order.
 * - Global List Sorting: resources with >= 1 label appear before unlabeled resources; labeled
 *   resources sort lexicographically by their sorted key=value pairs (e.g. `Loc=HKG` < `Loc=SGP`,
 *   `Loc=HKG` < `Lod=HKG`, `A=...` < `B=...`).
 *
 * Query Grammar (intended for both UI unified search boxes and `lib.label` / `lib.search`):
 * -----------------------------------------------------------------------------------------
 * 1. Top-level terms are separated by whitespace (outside parentheses/quotes) and combined with AND.
 *    Legacy comma-separated label selectors (e.g. `location=SGP,transport!=US`) are also supported.
 *
 * 2. Plain text terms (tokens without `=` and not wrapped in `(...)`):
 *    - Case-insensitive substring match against searchable resource fields (name, type, username,
 *      keyName, description, target, etc.) as well as label keys and values.
 *
 * 3. Direct label predicates (top-level tokens containing `=`):
 *    - `key=*`       : resource has label `key` (existence check)
 *    - `key!=*`      : resource does NOT have label `key` (absence check)
 *    - `key=val`     : exact value match; supports `*` wildcards (e.g. `location=HK*`, `location=*GP`)
 *    - `key!=val`    : key absent OR value does not match `val` (supports `*` wildcards)
 *    - `key^=prefix` : label value starts with `prefix`
 *    - `key$=suffix` : label value ends with `suffix`
 *    - `key~=substr` : label value contains `substr` (or regex if `/pattern/` / `/pattern/i`)
 *    - `key!^=prefix`, `key!$=suffix`, `key!~=substr`: negated prefix / suffix / contains
 *
 * 4. Parenthesized boolean expressions `(...)`:
 *    - Supports `&&` (AND), `||` (OR), `!` (NOT), and arbitrary nested parentheses `(...)`.
 *    - Supports all label operators above plus bare `key` (exists) and `!key` (not exists).
 *    - Example: `(location^=HKG && location$=HKG && location~=SGP)` matches resources whose
 *      `location` label starts with `HKG`, ends with `HKG`, and contains `SGP`.
 */

const LABEL_NAME_RE = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,61}[A-Za-z0-9])?$/;
const LABEL_PREFIX_RE =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;
const LABEL_VALUE_RE = /^(?:[A-Za-z0-9](?:[A-Za-z0-9._-]{0,61}[A-Za-z0-9])?)?$/;

/**
 * Validate a label key (`[prefix/]name`, no whitespace).
 */
export function validateLabelKey(key) {
  if (typeof key !== 'string' || !key) {
    return { valid: false, error: 'Label key is required' };
  }
  if (/\s/.test(key)) {
    return { valid: false, error: `Label key "${key}" cannot contain spaces` };
  }
  const slashIdx = key.indexOf('/');
  if (slashIdx !== -1) {
    if (key.indexOf('/', slashIdx + 1) !== -1) {
      return { valid: false, error: `Label key "${key}" may contain at most one "/"` };
    }
    const prefix = key.slice(0, slashIdx);
    const name = key.slice(slashIdx + 1);
    if (!prefix || prefix.length > 253 || !LABEL_PREFIX_RE.test(prefix)) {
      return {
        valid: false,
        error: `Label key prefix "${prefix}" must use lowercase letters, digits, "." or "-" (max 253 chars)`,
      };
    }
    if (!name || name.length > 63 || !LABEL_NAME_RE.test(name)) {
      return {
        valid: false,
        error: `Label key name "${name}" must be 1-63 chars using letters, digits, ".", "_" or "-", starting and ending with a letter or digit`,
      };
    }
    return { valid: true };
  }
  if (key.length > 63 || !LABEL_NAME_RE.test(key)) {
    return {
      valid: false,
      error: `Label key "${key}" must be 1-63 chars using letters, digits, ".", "_" or "-", starting and ending with a letter or digit`,
    };
  }
  return { valid: true };
}

/**
 * Validate a label value (empty or 1-63 chars using letters, digits, ".", "_" or "-", no spaces).
 */
export function validateLabelValue(value) {
  const str = value === undefined || value === null ? '' : String(value);
  if (/\s/.test(str)) {
    return { valid: false, error: `Label value "${str}" cannot contain spaces` };
  }
  if (str.length > 63 || !LABEL_VALUE_RE.test(str)) {
    return {
      valid: false,
      error: `Label value "${str}" must be empty or 1-63 chars using letters, digits, ".", "_" or "-", starting and ending with a letter or digit`,
    };
  }
  return { valid: true };
}

/**
 * Validate an entire labels object or entry array.
 * Returns `{ valid, errors, labels }` where `labels` has keys sorted lexicographically.
 */
export function validateLabels(raw) {
  const errors = [];
  const entries = [];

  if (!raw) return { valid: true, errors: [], labels: {} };

  let pairs = null;
  if (Array.isArray(raw)) {
    pairs = raw.map((item) => [String(item?.key ?? ''), item?.value]);
  } else if (typeof raw === 'object') {
    pairs = Object.entries(raw);
  } else {
    errors.push('Labels must be an object');
  }

  if (pairs) {
    for (const [k, vRaw] of pairs) {
      const v = vRaw === undefined || vRaw === null ? '' : String(vRaw);
      const kr = validateLabelKey(k);
      if (!kr.valid) errors.push(kr.error);
      const vr = validateLabelValue(v);
      if (!vr.valid) errors.push(vr.error);
      if (kr.valid && vr.valid) entries.push([k, v]);
    }
  }

  entries.sort(([ka], [kb]) => (ka < kb ? -1 : ka > kb ? 1 : 0));
  const sorted = {};
  for (const [k, v] of entries) {
    sorted[k] = v;
  }
  return { valid: errors.length === 0, errors, labels: sorted };
}

/**
 * Normalize raw labels object or array into a K8s-valid plain object with keys sorted lexicographically.
 */
export function normalizeLabels(raw) {
  const { labels } = validateLabels(raw);
  return labels;
}

/**
 * Extract labels from a generic item (supports `item.labels`, `item.nodeMeta.label`, `item.nodeMeta.labels`).
 */
function extractItemLabels(item) {
  if (!item || typeof item !== 'object') return {};
  if (item.nodeMeta?.label && typeof item.nodeMeta.label === 'object') return item.nodeMeta.label;
  if (item.nodeMeta?.labels && typeof item.nodeMeta.labels === 'object') return item.nodeMeta.labels;
  if (item.labels && typeof item.labels === 'object') return item.labels;
  return {};
}

/**
 * Produce sorted `[key, value]` entries for a labels object.
 */
export function getSortedLabelEntries(labels) {
  if (!labels || typeof labels !== 'object') return [];
  return Object.entries(labels)
    .map(([k, v]) => [String(k), String(v ?? '')])
    .sort(([ka], [kb]) => (ka < kb ? -1 : ka > kb ? 1 : 0));
}

/**
 * Canonical string sort key for table sorting:
 * - Labeled items start with `'0:'` + sorted `k=v` pairs so they ALWAYS precede unlabeled items (`'1:'`).
 */
export function getLabelSortKey(labels) {
  const entries = getSortedLabelEntries(labels);
  if (entries.length === 0) return '1:';
  return `0:${entries.map(([k, v]) => `${k}=${v}`).join('\u0001')}`;
}

/**
 * Comparator implementing SubScript's canonical label ordering:
 * 1. Items WITH labels always come before items WITHOUT labels.
 * 2. Within each item, labels are sorted by key (lexicographical).
 * 3. Between two labeled items, compare sorted `(key, value)` pairs lexicographically
 *    (e.g. `Loc=HKG` before `Loc=SGP`, `Loc=HKG` before `Lod=HKG`, `A=...` before `B=...`).
 */
export function compareByLabels(itemA, itemB) {
  const entriesA = getSortedLabelEntries(extractItemLabels(itemA));
  const entriesB = getSortedLabelEntries(extractItemLabels(itemB));
  const hasA = entriesA.length > 0;
  const hasB = entriesB.length > 0;

  if (hasA && !hasB) return -1;
  if (!hasA && hasB) return 1;
  if (!hasA && !hasB) return 0;

  const minLen = Math.min(entriesA.length, entriesB.length);
  for (let i = 0; i < minLen; i += 1) {
    const [ka, va] = entriesA[i];
    const [kb, vb] = entriesB[i];
    if (ka !== kb) return ka < kb ? -1 : 1;
    if (va !== vb) return va < vb ? -1 : 1;
  }
  return entriesA.length - entriesB.length;
}

/**
 * Return a new array sorted by canonical label ordering (stable tie-breaking preserves original order).
 */
export function sortItemsByLabels(items) {
  if (!Array.isArray(items)) return [];
  return items
    .map((item, idx) => ({ item, idx }))
    .sort((a, b) => compareByLabels(a.item, b.item) || a.idx - b.idx)
    .map((x) => x.item);
}

function unquote(str) {
  const s = String(str ?? '').trim();
  if (
    (s.startsWith('"') && s.endsWith('"') && s.length >= 2) ||
    (s.startsWith("'") && s.endsWith("'") && s.length >= 2)
  ) {
    return s.slice(1, -1);
  }
  return s;
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesWildcardValue(actual, pattern) {
  if (pattern === '*') return true;
  if (!pattern.includes('*')) return actual === pattern;
  const regexStr = `^${pattern.split('*').map(escapeRegExp).join('.*')}$`;
  return new RegExp(regexStr).test(actual);
}

function matchesContainsValue(actual, pattern) {
  if (pattern.startsWith('/') && pattern.length >= 2) {
    const lastSlash = pattern.lastIndexOf('/');
    if (lastSlash > 0) {
      const body = pattern.slice(1, lastSlash);
      const flags = pattern.slice(lastSlash + 1);
      try {
        return new RegExp(body, flags).test(actual);
      } catch {
        // fallback to literal substring
      }
    }
  }
  return actual.includes(pattern);
}

function parseLabelPredicateAtom(rawAtom) {
  const text = String(rawAtom || '').trim();
  if (!text) return null;

  const m = text.match(/^([A-Za-z0-9._/-]+)\s*(!\^=|!\$=|!~=|\^=|\$=|~=|!=|=)\s*(.*)$/);
  if (m) {
    const key = m[1].trim();
    const op = m[2];
    const value = unquote(m[3]);
    return { type: 'predicate', key, op, value };
  }

  if (text.startsWith('!')) {
    const key = text.slice(1).trim();
    if (key) return { type: 'predicate', key, op: '!exists', value: '' };
  }

  return { type: 'predicate', key: text, op: 'exists', value: '' };
}

function evalLabelPredicate(labels, pred) {
  const hasKey = Object.prototype.hasOwnProperty.call(labels, pred.key);
  const val = hasKey ? String(labels[pred.key]) : '';

  switch (pred.op) {
    case '=':
      if (pred.value === '*') return hasKey;
      return hasKey && matchesWildcardValue(val, pred.value);
    case '!=':
      if (pred.value === '*') return !hasKey;
      return !hasKey || !matchesWildcardValue(val, pred.value);
    case '^=':
      return hasKey && val.startsWith(pred.value);
    case '!^=':
      return !hasKey || !val.startsWith(pred.value);
    case '$=':
      return hasKey && val.endsWith(pred.value);
    case '!$=':
      return !hasKey || !val.endsWith(pred.value);
    case '~=':
      return hasKey && matchesContainsValue(val, pred.value);
    case '!~=':
      return !hasKey || !matchesContainsValue(val, pred.value);
    case 'exists':
      return hasKey;
    case '!exists':
      return !hasKey;
    default:
      return true;
  }
}

function tokenizeExpr(exprStr) {
  const tokens = [];
  let i = 0;
  const len = exprStr.length;

  while (i < len) {
    const ch = exprStr[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === '(' || ch === ')') {
      tokens.push({ type: ch });
      i += 1;
      continue;
    }
    if (ch === '&' && exprStr[i + 1] === '&') {
      tokens.push({ type: 'AND' });
      i += 2;
      continue;
    }
    if (ch === '|' && exprStr[i + 1] === '|') {
      tokens.push({ type: 'OR' });
      i += 2;
      continue;
    }
    if (ch === '!' && exprStr[i + 1] !== '=') {
      const next = exprStr[i + 1];
      if (next === '(' || next === '!' || /\s/.test(next || '')) {
        tokens.push({ type: 'NOT' });
        i += 1;
        continue;
      }
    }

    let buf = '';
    let quote = null;
    while (i < len) {
      const c = exprStr[i];
      if (quote) {
        buf += c;
        if (c === quote && exprStr[i - 1] !== '\\') quote = null;
        i += 1;
        continue;
      }
      if (c === '"' || c === "'") {
        quote = c;
        buf += c;
        i += 1;
        continue;
      }
      if (
        /\s/.test(c) ||
        c === '(' ||
        c === ')' ||
        (c === '&' && exprStr[i + 1] === '&') ||
        (c === '|' && exprStr[i + 1] === '|')
      ) {
        break;
      }
      buf += c;
      i += 1;
    }
    if (buf) {
      const upper = buf.toUpperCase();
      if (upper === 'AND') tokens.push({ type: 'AND' });
      else if (upper === 'OR') tokens.push({ type: 'OR' });
      else if (upper === 'NOT') tokens.push({ type: 'NOT' });
      else tokens.push({ type: 'ATOM', value: buf });
    }
  }
  return tokens;
}

function parseBooleanExpression(exprStr) {
  const tokens = tokenizeExpr(exprStr);
  let pos = 0;

  const peek = () => tokens[pos] || null;
  const consume = () => tokens[pos++];

  function parseOr() {
    let left = parseAnd();
    while (peek()?.type === 'OR') {
      consume();
      const right = parseAnd();
      left = { type: 'or', left, right };
    }
    return left;
  }

  function parseAnd() {
    let left = parseNot();
    while (peek() && peek().type !== 'OR' && peek().type !== ')') {
      if (peek().type === 'AND') consume();
      const right = parseNot();
      if (!right) break;
      left = { type: 'and', left, right };
    }
    return left;
  }

  function parseNot() {
    if (peek()?.type === 'NOT') {
      consume();
      const inner = parseNot();
      return inner ? { type: 'not', expr: inner } : null;
    }
    if (peek()?.type === '(') {
      consume();
      const inner = parseOr();
      if (peek()?.type === ')') consume();
      return inner;
    }
    const tok = peek();
    if (tok?.type === 'ATOM') {
      consume();
      return parseLabelPredicateAtom(tok.value);
    }
    return null;
  }

  return parseOr();
}

function evalAst(labels, node) {
  if (!node) return true;
  switch (node.type) {
    case 'and':
      return evalAst(labels, node.left) && evalAst(labels, node.right);
    case 'or':
      return evalAst(labels, node.left) || evalAst(labels, node.right);
    case 'not':
      return !evalAst(labels, node.expr);
    case 'predicate':
      return evalLabelPredicate(labels, node);
    default:
      return true;
  }
}

function splitTopLevelTokens(input, { splitCommas = false } = {}) {
  const tokens = [];
  let buf = '';
  let depth = 0;
  let quote = null;

  const flush = () => {
    const trimmed = buf.trim();
    if (trimmed) tokens.push(trimmed);
    buf = '';
  };

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (quote) {
      buf += ch;
      if (ch === quote && input[i - 1] !== '\\') quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      buf += ch;
      continue;
    }
    if (ch === '(') {
      if (depth === 0 && buf.trim()) flush();
      depth += 1;
      buf += ch;
      continue;
    }
    if (ch === ')') {
      depth = Math.max(0, depth - 1);
      buf += ch;
      if (depth === 0) flush();
      continue;
    }
    if (depth === 0 && (/\s/.test(ch) || (splitCommas && ch === ','))) {
      flush();
      continue;
    }
    buf += ch;
  }
  flush();
  return tokens;
}

export function parseSearchQuery(query) {
  const raw = String(query || '').trim();
  if (!raw) return { textTerms: [], labelAsts: [] };

  const tokens = splitTopLevelTokens(raw, { splitCommas: false });
  const textTerms = [];
  const labelAsts = [];

  for (const token of tokens) {
    if (token.startsWith('(') && token.endsWith(')')) {
      const ast = parseBooleanExpression(token);
      if (ast) labelAsts.push(ast);
    } else if (token.includes('=')) {
      const subParts = token.split(',').map((s) => s.trim()).filter(Boolean);
      for (const sp of subParts) {
        const pred = parseLabelPredicateAtom(sp);
        if (pred) labelAsts.push(pred);
      }
    } else {
      textTerms.push(unquote(token).toLowerCase());
    }
  }

  return { textTerms, labelAsts };
}

export function parseLabelSelector(selector) {
  if (!selector) return [];
  if (typeof selector === 'object' && !Array.isArray(selector)) {
    return Object.entries(selector)
      .filter(([k]) => Boolean(String(k).trim()))
      .map(([key, value]) => ({ type: 'predicate', key: String(key).trim(), op: '=', value: String(value) }));
  }

  const raw = String(selector).trim();
  if (!raw) return [];

  const tokens = splitTopLevelTokens(raw, { splitCommas: true });
  const asts = [];
  for (const token of tokens) {
    if (token.startsWith('(') && token.endsWith(')')) {
      const ast = parseBooleanExpression(token);
      if (ast) asts.push(ast);
    } else {
      const pred = parseLabelPredicateAtom(token);
      if (pred) asts.push(pred);
    }
  }
  return asts;
}

export function matchesLabelSelector(entityLabels, selector) {
  const asts = parseLabelSelector(selector);
  if (asts.length === 0) return true;
  const labels = entityLabels && typeof entityLabels === 'object' ? entityLabels : {};
  return asts.every((ast) => evalAst(labels, ast));
}

export function matchesSearchQuery(item, query, opts = {}) {
  const parsed = typeof query === 'string' ? parseSearchQuery(query) : query;
  if (!parsed || (parsed.textTerms.length === 0 && parsed.labelAsts.length === 0)) return true;

  const labels = extractItemLabels(item);
  if (parsed.labelAsts.length > 0 && !parsed.labelAsts.every((ast) => evalAst(labels, ast))) {
    return false;
  }

  if (parsed.textTerms.length === 0) return true;

  const defaultFields = [
    'name',
    'type',
    'username',
    'status',
    'keyName',
    'description',
    'target',
    'format',
    'sourceType',
    'kind',
    'notes',
  ];
  const fields = Array.isArray(opts.fields) && opts.fields.length > 0 ? opts.fields : defaultFields;
  const haystackParts = [];

  if (typeof opts.getText === 'function') {
    const extra = opts.getText(item);
    if (Array.isArray(extra)) haystackParts.push(...extra.map((x) => String(x || '')));
    else if (extra) haystackParts.push(String(extra));
  }

  for (const f of fields) {
    if (item && item[f] !== undefined && item[f] !== null) {
      haystackParts.push(String(item[f]));
    }
  }
  for (const [k, v] of Object.entries(labels)) {
    haystackParts.push(k, String(v));
  }

  const haystack = haystackParts.join(' ').toLowerCase();
  return parsed.textTerms.every((term) => haystack.includes(term));
}

export function filterByQuery(items, query, opts = {}) {
  const list = Array.isArray(items) ? items : [];
  const parsed = parseSearchQuery(query);
  if (parsed.textTerms.length === 0 && parsed.labelAsts.length === 0) return list;
  return list.filter((item) => matchesSearchQuery(item, parsed, opts));
}
