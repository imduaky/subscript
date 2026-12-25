import React, { useMemo } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { javascript } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import { yaml } from '@codemirror/lang-yaml';
import { oneDark } from '@codemirror/theme-one-dark';
import { useApp } from '../context/AppContext.jsx';
import '../styles/editor.css';

/**
 * CodeMirror 6 editor that expands naturally to display full script content,
 * introducing an internal scrollbar only when height exceeds 80% of the viewport (`80vh`).
 */
export default function CodeEditor({
  value = '',
  onChange,
  language = 'javascript',
  minHeight = '140px',
  maxHeight = '80vh',
  readOnly = false,
}) {
  const { resolvedThemeMode } = useApp();

  const extensions = useMemo(() => {
    if (language === 'json') return [json()];
    if (language === 'yaml') return [yaml()];
    return [javascript()];
  }, [language]);

  return (
    <div className="subscript-code-editor">
      <CodeMirror
        value={value}
        minHeight={minHeight}
        maxHeight={maxHeight}
        theme={resolvedThemeMode === 'dark' ? oneDark : 'light'}
        extensions={extensions}
        editable={!readOnly}
        onChange={(val) => onChange && onChange(val)}
        basicSetup={{
          lineNumbers: true,
          foldGutter: true,
          highlightActiveLine: !readOnly,
        }}
      />
    </div>
  );
}
