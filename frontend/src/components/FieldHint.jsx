import React from 'react';
import { Box, Tooltip, Typography, Link, useMediaQuery } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import HelpOutlineIcon from '@mui/icons-material/HelpOutline';
import { useTranslation } from 'react-i18next';
import { resolveLocalizedText } from '../utils/uiHelpers.js';

/**
 * Safely parse plain text containing Markdown links `[label](https://...)`
 * without using dangerouslySetInnerHTML.
 */
function renderSafeMarkdownText(text) {
  const str = String(text || '');
  const parts = [];
  const linkRe = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;
  let lastIdx = 0;
  let match;

  while ((match = linkRe.exec(str)) !== null) {
    if (match.index > lastIdx) {
      parts.push(str.slice(lastIdx, match.index));
    }
    parts.push(
      <Link
        key={match.index}
        href={match[2]}
        target="_blank"
        rel="noopener noreferrer"
        underline="hover"
        color="inherit"
        sx={{ fontWeight: 600 }}
      >
        {match[1]}
      </Link>,
    );
    lastIdx = match.index + match[0].length;
  }

  if (lastIdx < str.length) {
    parts.push(str.slice(lastIdx));
  }
  return parts;
}

/**
 * Reusable field/term explanation component:
 * - Desktop (md+): displays an interactive hover Tooltip (optional bold `sourceTitle` line + description)
 * - Mobile (<md): renders a compact caption underneath
 */
export default function FieldHint({ label, sourceTitle = '', description, children, showIcon = true }) {
  const { i18n } = useTranslation();
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const resolvedDesc = resolveLocalizedText(description, i18n.language);

  const hasTooltip = Boolean(sourceTitle || resolvedDesc);

  if (!hasTooltip) {
    return children || <span>{label}</span>;
  }

  const renderedDesc = resolvedDesc ? renderSafeMarkdownText(resolvedDesc) : null;

  if (isMobile) {
    return (
      <Box sx={{ width: '100%' }}>
        {children || <Typography variant="body2">{label}</Typography>}
        {renderedDesc && (
          <Typography
            variant="caption"
            color="text.secondary"
            className="subscript-mobile-hint"
            component="div"
          >
            {renderedDesc}
          </Typography>
        )}
      </Box>
    );
  }

  return (
    <Tooltip
      title={
        <Box sx={{ fontSize: 12.5, lineHeight: 1.5, whiteSpace: 'pre-line' }}>
          {sourceTitle && (
            <Box sx={{ fontWeight: 600, mb: renderedDesc ? 0.35 : 0 }}>{sourceTitle}</Box>
          )}
          {renderedDesc && <Box>{renderedDesc}</Box>}
        </Box>
      }
      arrow
      placement="top-start"
      enterDelay={150}
    >
      <Box
        component={children ? 'div' : 'span'}
        sx={{
          display: children ? 'flex' : 'inline-flex',
          alignItems: 'center',
          gap: 0.5,
          width: children ? '100%' : 'auto',
          cursor: 'help',
        }}
      >
        {children || <span>{label}</span>}
        {showIcon && !children && <HelpOutlineIcon sx={{ fontSize: 15, opacity: 0.65 }} />}
      </Box>
    </Tooltip>
  );
}
