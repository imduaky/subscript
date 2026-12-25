import React, { useState, useEffect } from 'react';
import { TextField } from '@mui/material';
import { NO_PM_SLOT_PROPS } from '../../utils/uiHelpers.js';

function arrayToText(val) {
  if (Array.isArray(val)) return val.join(', ');
  return val == null ? '' : String(val);
}

function textToArray(raw) {
  return String(raw || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Controlled comma-separated list TextField that preserves trailing commas and spaces while typing,
 * syncing parsed string[] values cleanly on every edit without swallowing punctuation.
 */
export default function CommaListField({
  label,
  value,
  onChange,
  required = false,
  fullWidth = true,
  size = 'small',
}) {
  const [text, setText] = useState(() => arrayToText(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setText(arrayToText(value));
    }
  }, [value, focused]);

  return (
    <TextField
      fullWidth={fullWidth}
      size={size}
      required={required}
      label={label}
      slotProps={NO_PM_SLOT_PROPS}
      value={text}
      onFocus={() => setFocused(true)}
      onBlur={() => {
        setFocused(false);
        setText(arrayToText(value));
      }}
      onChange={(e) => {
        const nextText = e.target.value;
        setText(nextText);
        onChange(textToArray(nextText));
      }}
    />
  );
}
