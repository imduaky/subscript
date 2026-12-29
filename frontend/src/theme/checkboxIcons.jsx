import React from 'react';

export function Md3CheckboxUnchecked() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <rect
        x="2"
        y="2"
        width="16"
        height="16"
        rx="5.5"
        ry="5.5"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeOpacity="0.65"
      />
    </svg>
  );
}

export function Md3CheckboxChecked() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <rect x="2" y="2" width="16" height="16" rx="5.5" ry="5.5" fill="currentColor" />
      <path
        d="M6.2 10.3L8.8 12.9L14 7.4"
        stroke="var(--sub-on-primary, #ffffff)"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Md3CheckboxIndeterminate() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <rect x="2" y="2" width="16" height="16" rx="5.5" ry="5.5" fill="currentColor" />
      <path
        d="M6.5 10H13.5"
        stroke="var(--sub-on-primary, #ffffff)"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
    </svg>
  );
}
