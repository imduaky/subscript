import React, { useMemo } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { javascript } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import { yaml } from '@codemirror/lang-yaml';
import { oneDark } from '@codemirror/theme-one-dark';
import { useTranslation } from 'react-i18next';
import { useApp } from '../context/AppContext.jsx';
import { createSubScriptIdeExtensions } from '../utils/subscriptIde.js';
import ClipboardActions from './ClipboardActions.jsx';
import '../styles/editor.css';

/**
 * CodeMirror 6 editor with optional SubScript Mini-IDE autocomplete & hover documentation
 * (`ideKind`: `'request' | 'subscribe' | 'node_group' | 'node' | 'override'`),
 * plus an integrated floating MD3 Copy / Paste (Replace or Append) action pill.
 */
export default function CodeEditor({
  value = '',
  onChange,
  language = 'javascript',
  ideKind = '',
  minHeight = '140px',
  maxHeight = '80vh',
  readOnly = false,
  showClipboardActions = true,
}) {
  const { resolvedThemeMode } = useApp();
  const { i18n } = useTranslation();

  const extensions = useMemo(() => {
    if (language === 'json') return [json()];
    if (language === 'yaml') return [yaml()];
    if (language === 'text') return [];
    const base = [javascript()];
    if (ideKind && !readOnly) {
      base.push(...createSubScriptIdeExtensions({ scriptKind: ideKind, lang: i18n.language }));
    }
    return base;
  }, [language, ideKind, readOnly, i18n.language]);

  const basicSetup = useMemo(
    () => ({
      lineNumbers: true,
      foldGutter: true,
      highlightActiveLine: !readOnly,
      autocompletion: !readOnly,
      closeBrackets: !readOnly,
      bracketMatching: true,
      indentOnInput: true,
    }),
    [readOnly],
  );

  return (
    <div className="subscript-code-editor">
      {showClipboardActions && (
        <div className="subscript-code-editor-actions">
          <ClipboardActions
            value={value}
            onChange={onChange}
            readOnly={readOnly}
            compact
          />
        </div>
      )}
      <CodeMirror
        value={value}
        minHeight={minHeight}
        maxHeight={maxHeight}
        theme={resolvedThemeMode === 'dark' ? oneDark : 'light'}
        extensions={extensions}
        editable={!readOnly}
        onChange={(val) => onChange && onChange(val)}
        basicSetup={basicSetup}
      />
    </div>
  );
}
