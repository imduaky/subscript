import React, { useState } from 'react';
import { TextField } from '@mui/material';

/**
 * Proxy secret / password input field designed to:
 * 1. Never trigger browser password managers (uses text input + CSS text-security instead of type="password")
 * 2. Reveal plaintext immediately while hovered by mouse so users can easily verify credentials
 */
export default function PasswordHoverField({
  value,
  onChange,
  label,
  required = false,
  size = 'small',
  fullWidth = true,
  sx = {},
  ...rest
}) {
  const [hovered, setHovered] = useState(false);

  return (
    <TextField
      {...rest}
      type="text"
      size={size}
      fullWidth={fullWidth}
      required={required}
      label={label}
      value={value ?? ''}
      onChange={onChange}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className={`subscript-masked-input ${hovered ? 'revealed' : ''}`}
      autoComplete="off"
      slotProps={{
        htmlInput: {
          autoComplete: 'off',
          'data-1p-ignore': 'true',
          'data-lpignore': 'true',
          'data-bwignore': 'true',
          spellCheck: false,
        },
      }}
      sx={sx}
    />
  );
}
