import React from 'react';
import { createTheme } from '@mui/material/styles';
import {
  Md3CheckboxChecked,
  Md3CheckboxIndeterminate,
  Md3CheckboxUnchecked,
} from './checkboxIcons.jsx';

/**
 * Material Design 3 (MD3) Color Presets & Tonal Surface System.
 *
 * - Default preset is `sky` (cool-toned Sky Blue), preserving SubScript's signature cool look.
 * - Additional Android-style Material You presets (`indigo`, `sage`, `teal`, `lavender`, `coral`)
 *   each ship curated Light & Dark tonal surface hierarchies and container roles so contrast
 *   stays crisp and accessible in both color modes.
 * - All components adopt MD3 Shape Scale:
 *   - Full pill (9999px): Buttons, IconButtons, Chips, Switches, Nav active pills, Search bars
 *   - Medium (14px): Inputs, Selects, Menus items, Code blocks
 *   - Large (18-22px): Cards, Menus, Floating side panels, Lists
 *   - Extra Large (28px): Dialogs, Modal Navigation Drawer
 */
export const DEFAULT_COLOR_THEME = 'sky';

export const MD3_COLOR_THEMES = [
  {
    id: 'sky',
    swatch: { light: '#0288d1', dark: '#63c7f8', accent: '#c9ebff' },
    light: {
      primary: '#0277bd',
      primaryRgb: '2, 119, 189',
      onPrimary: '#ffffff',
      primaryContainer: '#d2eeff',
      onPrimaryContainer: '#003352',
      secondary: '#4b616f',
      secondaryContainer: '#d2e5f3',
      onSecondaryContainer: '#0b2837',
      surface: '#f5f9fc',
      surfaceLowest: '#ffffff',
      surfaceLow: '#eff5f9',
      surfaceContainer: '#e8f0f6',
      surfaceHigh: '#e1ebf3',
      surfaceHighest: '#dae5ef',
      outline: '#6f7980',
      outlineVariant: 'rgba(15, 23, 42, 0.11)',
    },
    dark: {
      primary: '#63c7f8',
      primaryRgb: '99, 199, 248',
      onPrimary: '#003549',
      primaryContainer: '#004d69',
      onPrimaryContainer: '#c9ebff',
      secondary: '#b3cad7',
      secondaryContainer: '#243b47',
      onSecondaryContainer: '#cfe6f4',
      surface: '#111418',
      surfaceLowest: '#0c0f13',
      surfaceLow: '#171b20',
      surfaceContainer: '#1d2228',
      surfaceHigh: '#242a32',
      surfaceHighest: '#2d343e',
      outline: '#8a939c',
      outlineVariant: 'rgba(148, 163, 184, 0.17)',
    },
  },
  {
    id: 'pink',
    swatch: { light: '#e07a9f', dark: '#ffb3ce', accent: '#ffe0ec' },
    light: {
      primary: '#c45882',
      primaryRgb: '196, 88, 130',
      onPrimary: '#ffffff',
      primaryContainer: '#ffdce8',
      onPrimaryContainer: '#491029',
      secondary: '#755763',
      secondaryContainer: '#f8e0e9',
      onSecondaryContainer: '#331924',
      surface: '#fdf7f9',
      surfaceLowest: '#ffffff',
      surfaceLow: '#faf0f4',
      surfaceContainer: '#f5e8ee',
      surfaceHigh: '#efe0e7',
      surfaceHighest: '#e8d7df',
      outline: '#86727b',
      outlineVariant: 'rgba(64, 24, 42, 0.1)',
    },
    dark: {
      primary: '#ffb3ce',
      primaryRgb: '255, 179, 206',
      onPrimary: '#591633',
      primaryContainer: '#7c2b4c',
      onPrimaryContainer: '#ffdce8',
      secondary: '#e3bccb',
      secondaryContainer: '#432c36',
      onSecondaryContainer: '#f8e0e9',
      surface: '#181215',
      surfaceLowest: '#120d10',
      surfaceLow: '#20181c',
      surfaceContainer: '#271e22',
      surfaceHigh: '#30252a',
      surfaceHighest: '#3a2e34',
      outline: '#9d8992',
      outlineVariant: 'rgba(218, 176, 194, 0.17)',
    },
  },
  {
    id: 'rose',
    swatch: { light: '#b83b5e', dark: '#ffb2c1', accent: '#ffd9e0' },
    light: {
      primary: '#b33658',
      primaryRgb: '179, 54, 88',
      onPrimary: '#ffffff',
      primaryContainer: '#ffd9e0',
      onPrimaryContainer: '#42091b',
      secondary: '#76565d',
      secondaryContainer: '#f6dde2',
      onSecondaryContainer: '#31171e',
      surface: '#fdf7f8',
      surfaceLowest: '#ffffff',
      surfaceLow: '#f9f0f2',
      surfaceContainer: '#f4e7ea',
      surfaceHigh: '#eedee2',
      surfaceHighest: '#e7d5d9',
      outline: '#857276',
      outlineVariant: 'rgba(58, 18, 28, 0.1)',
    },
    dark: {
      primary: '#ffb2c1',
      primaryRgb: '255, 178, 193',
      onPrimary: '#5f1128',
      primaryContainer: '#82233f',
      onPrimaryContainer: '#ffd9e0',
      secondary: '#e5bcc4',
      secondaryContainer: '#452b31',
      onSecondaryContainer: '#f6dde2',
      surface: '#181113',
      surfaceLowest: '#120c0e',
      surfaceLow: '#20171a',
      surfaceContainer: '#271d20',
      surfaceHigh: '#302428',
      surfaceHighest: '#3a2d31',
      outline: '#9d888d',
      outlineVariant: 'rgba(218, 172, 182, 0.17)',
    },
  },
  {
    id: 'indigo',
    swatch: { light: '#4c56c0', dark: '#b6c1ff', accent: '#e0e3ff' },
    light: {
      primary: '#4c56c0',
      primaryRgb: '76, 86, 192',
      onPrimary: '#ffffff',
      primaryContainer: '#e0e3ff',
      onPrimaryContainer: '#0c1768',
      secondary: '#595d74',
      secondaryContainer: '#dfe1f8',
      onSecondaryContainer: '#181c33',
      surface: '#f7f8fd',
      surfaceLowest: '#ffffff',
      surfaceLow: '#f1f2fa',
      surfaceContainer: '#eaecf6',
      surfaceHigh: '#e3e5f2',
      surfaceHighest: '#dcdfee',
      outline: '#757786',
      outlineVariant: 'rgba(20, 24, 52, 0.11)',
    },
    dark: {
      primary: '#b6c1ff',
      primaryRgb: '182, 193, 255',
      onPrimary: '#1a247a',
      primaryContainer: '#333d9e',
      onPrimaryContainer: '#e0e3ff',
      secondary: '#c2c5dd',
      secondaryContainer: '#2c3049',
      onSecondaryContainer: '#dfe1f8',
      surface: '#11131a',
      surfaceLowest: '#0c0e14',
      surfaceLow: '#171a23',
      surfaceContainer: '#1d212c',
      surfaceHigh: '#252a38',
      surfaceHighest: '#2e3445',
      outline: '#8f92a3',
      outlineVariant: 'rgba(165, 174, 214, 0.17)',
    },
  },
  {
    id: 'lavender',
    swatch: { light: '#6750a4', dark: '#d0bcff', accent: '#eaddff' },
    light: {
      primary: '#6750a4',
      primaryRgb: '103, 80, 164',
      onPrimary: '#ffffff',
      primaryContainer: '#eaddff',
      onPrimaryContainer: '#21005d',
      secondary: '#625b71',
      secondaryContainer: '#e8def8',
      onSecondaryContainer: '#1d192b',
      surface: '#faf8fd',
      surfaceLowest: '#ffffff',
      surfaceLow: '#f4f0fa',
      surfaceContainer: '#ede8f5',
      surfaceHigh: '#e6e0f0',
      surfaceHighest: '#dfd8eb',
      outline: '#79747e',
      outlineVariant: 'rgba(32, 20, 56, 0.11)',
    },
    dark: {
      primary: '#d0bcff',
      primaryRgb: '208, 188, 255',
      onPrimary: '#381e72',
      primaryContainer: '#4f378b',
      onPrimaryContainer: '#eaddff',
      secondary: '#ccc2dc',
      secondaryContainer: '#362e49',
      onSecondaryContainer: '#e8def8',
      surface: '#141218',
      surfaceLowest: '#0f0d13',
      surfaceLow: '#1b1821',
      surfaceContainer: '#211d28',
      surfaceHigh: '#292432',
      surfaceHighest: '#332d3e',
      outline: '#938f99',
      outlineVariant: 'rgba(182, 168, 208, 0.17)',
    },
  },
  {
    id: 'sage',
    swatch: { light: '#2a7253', dark: '#82d5ad', accent: '#c8f0db' },
    light: {
      primary: '#2a7253',
      primaryRgb: '42, 114, 83',
      onPrimary: '#ffffff',
      primaryContainer: '#c8f0db',
      onPrimaryContainer: '#053823',
      secondary: '#4d6357',
      secondaryContainer: '#d4e8dc',
      onSecondaryContainer: '#122b1f',
      surface: '#f5faf7',
      surfaceLowest: '#ffffff',
      surfaceLow: '#eef5f1',
      surfaceContainer: '#e7f0ea',
      surfaceHigh: '#dfeae3',
      surfaceHighest: '#d7e4dc',
      outline: '#6f7a73',
      outlineVariant: 'rgba(15, 38, 25, 0.11)',
    },
    dark: {
      primary: '#82d5ad',
      primaryRgb: '130, 213, 173',
      onPrimary: '#003823',
      primaryContainer: '#105239',
      onPrimaryContainer: '#c8f0db',
      secondary: '#b4ccbe',
      secondaryContainer: '#243c31',
      onSecondaryContainer: '#d4e8dc',
      surface: '#101512',
      surfaceLowest: '#0b100d',
      surfaceLow: '#161c19',
      surfaceContainer: '#1c231f',
      surfaceHigh: '#232b27',
      surfaceHighest: '#2b3530',
      outline: '#89948d',
      outlineVariant: 'rgba(152, 184, 166, 0.17)',
    },
  },
  {
    id: 'mint',
    swatch: { light: '#1c8370', dark: '#7adbc5', accent: '#c5f4e8' },
    light: {
      primary: '#197a68',
      primaryRgb: '25, 122, 104',
      onPrimary: '#ffffff',
      primaryContainer: '#c5f4e8',
      onPrimaryContainer: '#00382e',
      secondary: '#4a645e',
      secondaryContainer: '#d1e9e3',
      onSecondaryContainer: '#0d2c26',
      surface: '#f4fbf9',
      surfaceLowest: '#ffffff',
      surfaceLow: '#ecf6f3',
      surfaceContainer: '#e5f0ed',
      surfaceHigh: '#ddeae7',
      surfaceHighest: '#d5e4e0',
      outline: '#6e7a77',
      outlineVariant: 'rgba(12, 42, 36, 0.11)',
    },
    dark: {
      primary: '#7adbc5',
      primaryRgb: '122, 219, 197',
      onPrimary: '#00382e',
      primaryContainer: '#065547',
      onPrimaryContainer: '#c5f4e8',
      secondary: '#b1cdc6',
      secondaryContainer: '#213c37',
      onSecondaryContainer: '#d1e9e3',
      surface: '#101514',
      surfaceLowest: '#0b100f',
      surfaceLow: '#161d1b',
      surfaceContainer: '#1c2422',
      surfaceHigh: '#232c2a',
      surfaceHighest: '#2b3633',
      outline: '#889591',
      outlineVariant: 'rgba(148, 188, 178, 0.17)',
    },
  },
  {
    id: 'teal',
    swatch: { light: '#006d75', dark: '#6ad5dc', accent: '#c2f0f3' },
    light: {
      primary: '#006d75',
      primaryRgb: '0, 109, 117',
      onPrimary: '#ffffff',
      primaryContainer: '#c2f0f3',
      onPrimaryContainer: '#00363a',
      secondary: '#4a6365',
      secondaryContainer: '#d1e7e9',
      onSecondaryContainer: '#0b2c2f',
      surface: '#f4fafb',
      surfaceLowest: '#ffffff',
      surfaceLow: '#edf5f6',
      surfaceContainer: '#e6eff0',
      surfaceHigh: '#dee9eb',
      surfaceHighest: '#d5e3e5',
      outline: '#6d797a',
      outlineVariant: 'rgba(12, 38, 42, 0.11)',
    },
    dark: {
      primary: '#6ad5dc',
      primaryRgb: '106, 213, 220',
      onPrimary: '#00363a',
      primaryContainer: '#004f55',
      onPrimaryContainer: '#c2f0f3',
      secondary: '#b0cbcd',
      secondaryContainer: '#203b3e',
      onSecondaryContainer: '#d1e7e9',
      surface: '#101516',
      surfaceLowest: '#0b0f10',
      surfaceLow: '#151c1d',
      surfaceContainer: '#1b2224',
      surfaceHigh: '#222b2d',
      surfaceHighest: '#2b3537',
      outline: '#889496',
      outlineVariant: 'rgba(148, 184, 188, 0.17)',
    },
  },
  {
    id: 'amber',
    swatch: { light: '#b37400', dark: '#f5c76e', accent: '#ffebb8' },
    light: {
      primary: '#9e6600',
      primaryRgb: '158, 102, 0',
      onPrimary: '#ffffff',
      primaryContainer: '#ffebb8',
      onPrimaryContainer: '#362000',
      secondary: '#6f5c3e',
      secondaryContainer: '#f2e2c4',
      onSecondaryContainer: '#291d08',
      surface: '#fcf9f3',
      surfaceLowest: '#ffffff',
      surfaceLow: '#f7f2e9',
      surfaceContainer: '#f1ebe0',
      surfaceHigh: '#ebe3d6',
      surfaceHighest: '#e4dbcc',
      outline: '#817563',
      outlineVariant: 'rgba(48, 36, 14, 0.11)',
    },
    dark: {
      primary: '#f5c76e',
      primaryRgb: '245, 199, 110',
      onPrimary: '#472c00',
      primaryContainer: '#6d4500',
      onPrimaryContainer: '#ffebb8',
      secondary: '#d9c4a0',
      secondaryContainer: '#3f3320',
      onSecondaryContainer: '#f2e2c4',
      surface: '#16130f',
      surfaceLowest: '#110e0b',
      surfaceLow: '#1d1914',
      surfaceContainer: '#242019',
      surfaceHigh: '#2d2820',
      surfaceHighest: '#373127',
      outline: '#9a8e7a',
      outlineVariant: 'rgba(206, 186, 148, 0.17)',
    },
  },
  {
    id: 'coral',
    swatch: { light: '#ad4b28', dark: '#ffb59a', accent: '#ffdbce' },
    light: {
      primary: '#ad4b28',
      primaryRgb: '173, 75, 40',
      onPrimary: '#ffffff',
      primaryContainer: '#ffdbce',
      onPrimaryContainer: '#3b1000',
      secondary: '#76574c',
      secondaryContainer: '#f5dfd7',
      onSecondaryContainer: '#2f1810',
      surface: '#fcf8f6',
      surfaceLowest: '#ffffff',
      surfaceLow: '#f7f1ee',
      surfaceContainer: '#f1e9e5',
      surfaceHigh: '#eae1dc',
      surfaceHighest: '#e3d8d3',
      outline: '#84736c',
      outlineVariant: 'rgba(48, 26, 18, 0.11)',
    },
    dark: {
      primary: '#ffb59a',
      primaryRgb: '255, 181, 154',
      onPrimary: '#5c1f08',
      primaryContainer: '#823416',
      onPrimaryContainer: '#ffdbce',
      secondary: '#e5bdb0',
      secondaryContainer: '#432e27',
      onSecondaryContainer: '#f5dfd7',
      surface: '#171211',
      surfaceLowest: '#110d0c',
      surfaceLow: '#1e1816',
      surfaceContainer: '#251e1c',
      surfaceHigh: '#2e2623',
      surfaceHighest: '#382e2b',
      outline: '#9e8d86',
      outlineVariant: 'rgba(212, 176, 164, 0.17)',
    },
  },
];

export const MD3_COLOR_THEME_MAP = Object.fromEntries(
  MD3_COLOR_THEMES.map((preset) => [preset.id, preset]),
);

export function resolveColorThemeId(colorThemeId) {
  return MD3_COLOR_THEME_MAP[colorThemeId] ? colorThemeId : DEFAULT_COLOR_THEME;
}

export function buildAppTheme(resolvedMode = 'light', colorThemeId = DEFAULT_COLOR_THEME) {
  const isDark = resolvedMode === 'dark';
  const preset = MD3_COLOR_THEME_MAP[resolveColorThemeId(colorThemeId)];
  const tokens = isDark ? preset.dark : preset.light;
  const softShadow = isDark
    ? '0 10px 30px rgba(0, 0, 0, 0.45), 0 2px 8px rgba(0, 0, 0, 0.3)'
    : '0 8px 28px rgba(15, 23, 42, 0.1), 0 2px 6px rgba(15, 23, 42, 0.05)';
  const menuShadow = isDark
    ? '0 8px 24px rgba(0, 0, 0, 0.42), 0 1px 4px rgba(0, 0, 0, 0.28)'
    : '0 8px 24px rgba(15, 23, 42, 0.12), 0 2px 6px rgba(15, 23, 42, 0.05)';

  return createTheme({
    md3: {
      ...tokens,
      id: preset.id,
      swatch: preset.swatch,
    },
    palette: {
      mode: resolvedMode,
      primary: {
        main: tokens.primary,
        contrastText: tokens.onPrimary,
      },
      secondary: {
        main: tokens.secondary,
        contrastText: isDark ? '#111418' : '#ffffff',
      },
      background: {
        default: tokens.surface,
        paper: isDark ? tokens.surfaceLow : tokens.surfaceLowest,
      },
      divider: tokens.outlineVariant,
      action: {
        hover: isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(15, 23, 42, 0.045)',
        selected: `rgba(${tokens.primaryRgb}, ${isDark ? 0.18 : 0.11})`,
      },
    },
    shape: {
      borderRadius: 14,
    },
    typography: {
      fontFamily: [
        '-apple-system',
        'BlinkMacSystemFont',
        '"Segoe UI"',
        'Roboto',
        '"Helvetica Neue"',
        'Arial',
        'sans-serif',
      ].join(','),
      h5: { fontWeight: 600 },
      h6: { fontWeight: 600, fontSize: '1.05rem' },
    },
    components: {
      MuiButton: {
        defaultProps: {
          disableElevation: true,
        },
        styleOverrides: {
          root: {
            textTransform: 'none',
            fontWeight: 500,
            borderRadius: 9999,
            fontSize: 'max(12.5px, 0.84rem)',
            paddingLeft: 18,
            paddingRight: 18,
            transition:
              'background-color 180ms cubic-bezier(0.2, 0, 0, 1), border-color 180ms ease, box-shadow 180ms ease, transform 120ms ease',
            '&:active': {
              transform: 'scale(0.98)',
            },
          },
          sizeSmall: {
            padding: '5px 14px',
          },
          contained: {
            boxShadow: 'none',
            '&:hover': {
              boxShadow: isDark
                ? `0 4px 14px rgba(${tokens.primaryRgb}, 0.25)`
                : `0 4px 12px rgba(${tokens.primaryRgb}, 0.24)`,
            },
          },
          outlined: {
            borderColor: tokens.outlineVariant,
            '&:hover': {
              borderColor: tokens.primary,
              backgroundColor: `rgba(${tokens.primaryRgb}, ${isDark ? 0.1 : 0.06})`,
            },
          },
          outlinedError: {
            borderColor: isDark ? 'rgba(244, 67, 54, 0.45)' : 'rgba(211, 47, 47, 0.35)',
          },
        },
      },
      MuiIconButton: {
        styleOverrides: {
          root: {
            borderRadius: 9999,
            transition:
              'background-color 160ms cubic-bezier(0.2, 0, 0, 1), color 160ms ease, transform 120ms ease',
            '&:active': {
              transform: 'scale(0.93)',
            },
          },
        },
      },
      MuiOutlinedInput: {
        styleOverrides: {
          root: {
            borderRadius: 14,
            fontSize: 'max(13px, 0.86rem)',
            backgroundColor: isDark ? tokens.surfaceContainer : tokens.surfaceLowest,
            transition: 'background-color 160ms ease, box-shadow 160ms ease',
            '& .MuiOutlinedInput-notchedOutline': {
              borderColor: tokens.outlineVariant,
              transition: 'border-color 160ms ease, border-width 160ms ease',
            },
            '&:hover .MuiOutlinedInput-notchedOutline': {
              borderColor: tokens.outline,
            },
            '&.Mui-focused .MuiOutlinedInput-notchedOutline': {
              borderColor: tokens.primary,
              borderWidth: 1.5,
            },
          },
          input: {
            fontSize: 'max(13px, 0.86rem)',
            lineHeight: 1.45,
          },
          inputSizeSmall: {
            padding: '8px 13px',
            fontSize: 'max(13px, 0.85rem)',
            lineHeight: 1.45,
          },
        },
      },
      MuiInputLabel: {
        styleOverrides: {
          root: {
            fontSize: 'max(13px, 0.85rem)',
          },
          sizeSmall: {
            fontSize: 'max(13px, 0.84rem)',
          },
        },
      },
      MuiSelect: {
        styleOverrides: {
          select: {
            fontSize: 'max(13px, 0.85rem)',
            lineHeight: 1.45,
          },
        },
      },
      MuiPaper: {
        styleOverrides: {
          root: {
            backgroundImage: 'none',
          },
          rounded: {
            borderRadius: 18,
          },
          outlined: {
            borderColor: tokens.outlineVariant,
          },
        },
      },
      MuiCard: {
        styleOverrides: {
          root: {
            borderRadius: 24,
            backgroundImage: 'none',
            border: `1px solid ${tokens.outlineVariant}`,
          },
        },
      },
      MuiModal: {
        styleOverrides: {
          root: {
            outline: 'none',
          },
        },
      },
      MuiDialog: {
        styleOverrides: {
          container: {
            outline: 'none',
          },
          paper: {
            borderRadius: 28,
            outline: 'none',
            backgroundColor: isDark ? tokens.surfaceContainer : tokens.surfaceLowest,
            border: `1px solid ${tokens.outlineVariant}`,
            boxShadow: softShadow,
          },
          paperFullScreen: {
            borderRadius: 0,
            border: 'none',
          },
        },
      },
      MuiDialogContent: {
        styleOverrides: {
          root: {
            padding: '12px 24px 20px',
          },
          dividers: {
            borderTop: 'none',
            borderBottom: 'none',
            padding: '12px 24px 20px',
          },
        },
      },
      MuiDialogActions: {
        styleOverrides: {
          root: {
            padding: '10px 24px 20px',
            gap: 8,
          },
        },
      },
      MuiDivider: {
        styleOverrides: {
          root: {
            borderColor: isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(15, 23, 42, 0.06)',
          },
        },
      },
      MuiDrawer: {
        styleOverrides: {
          paperAnchorLeft: {
            borderTopRightRadius: 28,
            borderBottomRightRadius: 28,
            backgroundColor: isDark ? tokens.surfaceLow : tokens.surfaceLowest,
          },
        },
      },
      MuiMenu: {
        styleOverrides: {
          paper: {
            borderRadius: 18,
            padding: '4px 0',
            backgroundColor: isDark ? tokens.surfaceContainer : tokens.surfaceLowest,
            border: `1px solid ${tokens.outlineVariant}`,
            boxShadow: menuShadow,
          },
        },
      },
      MuiPopover: {
        styleOverrides: {
          paper: {
            borderRadius: 18,
            backgroundColor: isDark ? tokens.surfaceContainer : tokens.surfaceLowest,
            border: `1px solid ${tokens.outlineVariant}`,
            boxShadow: menuShadow,
          },
        },
      },
      MuiAutocomplete: {
        styleOverrides: {
          paper: {
            borderRadius: 18,
            marginTop: 6,
            backgroundColor: isDark ? tokens.surfaceContainer : tokens.surfaceLowest,
            border: `1px solid ${tokens.outlineVariant}`,
            boxShadow: menuShadow,
          },
          listbox: {
            padding: '6px',
            '& .MuiAutocomplete-option': {
              borderRadius: 12,
              marginBottom: 2,
            },
          },
        },
      },
      MuiMenuItem: {
        styleOverrides: {
          root: {
            borderRadius: 12,
            margin: '2px 6px',
            padding: '7px 12px',
            transition: 'background-color 140ms ease',
            '&.Mui-selected': {
              backgroundColor: tokens.secondaryContainer,
              color: tokens.onSecondaryContainer,
              fontWeight: 500,
              '&:hover': {
                backgroundColor: tokens.secondaryContainer,
              },
            },
          },
        },
      },
      MuiListItemButton: {
        styleOverrides: {
          root: {
            transition:
              'background-color 180ms cubic-bezier(0.2, 0, 0, 1), color 160ms ease',
            '&.Mui-selected': {
              backgroundColor: tokens.secondaryContainer,
              color: tokens.onSecondaryContainer,
              '&:hover': {
                backgroundColor: tokens.secondaryContainer,
              },
            },
          },
        },
      },
      MuiChip: {
        styleOverrides: {
          root: {
            borderRadius: 9999,
            fontWeight: 500,
            transition:
              'background-color 160ms ease, border-color 160ms ease, transform 120ms ease',
          },
          filledDefault: {
            backgroundColor: tokens.surfaceHigh,
          },
          outlined: {
            borderColor: tokens.outlineVariant,
          },
          outlinedPrimary: {
            backgroundColor: `rgba(${tokens.primaryRgb}, ${isDark ? 0.12 : 0.07})`,
            borderColor: `rgba(${tokens.primaryRgb}, ${isDark ? 0.45 : 0.35})`,
          },
        },
      },
      // Authentic MD3 thick-track pill Switch (matching Android / Material 3 spec)
      MuiSwitch: {
        styleOverrides: {
          root: {
            width: 48,
            height: 28,
            padding: 0,
            margin: 4,
            display: 'inline-flex',
            alignItems: 'center',
            '&.MuiSwitch-sizeSmall': {
              width: 42,
              height: 24,
              '& .MuiSwitch-switchBase': {
                padding: 5,
                '&.Mui-checked': {
                  transform: 'translateX(18px)',
                  padding: 3,
                  '& .MuiSwitch-thumb': {
                    width: 18,
                    height: 18,
                  },
                },
              },
              '& .MuiSwitch-thumb': {
                width: 14,
                height: 14,
              },
            },
          },
          switchBase: {
            padding: 6,
            transitionDuration: '180ms',
            '&.Mui-checked': {
              transform: 'translateX(20px)',
              padding: 4,
              color: tokens.onPrimary,
              '& .MuiSwitch-thumb': {
                width: 20,
                height: 20,
                backgroundColor: tokens.onPrimary,
              },
              '& + .MuiSwitch-track': {
                backgroundColor: tokens.primary,
                borderColor: tokens.primary,
                opacity: 1,
              },
            },
          },
          thumb: {
            boxShadow: 'none',
            width: 16,
            height: 16,
            backgroundColor: tokens.outline,
            transition: 'width 160ms ease, height 160ms ease, background-color 160ms ease',
          },
          track: {
            borderRadius: 9999,
            opacity: 1,
            backgroundColor: tokens.surfaceHighest,
            border: `1.5px solid ${tokens.outline}`,
            boxSizing: 'border-box',
            transition: 'background-color 180ms ease, border-color 180ms ease',
          },
        },
      },
      MuiTabs: {
        styleOverrides: {
          indicator: {
            height: 3,
            borderRadius: '3px 3px 0 0',
          },
        },
      },
      MuiTab: {
        styleOverrides: {
          root: {
            textTransform: 'none',
            fontWeight: 500,
            borderRadius: '12px 12px 0 0',
            transition: 'background-color 160ms ease, color 160ms ease',
          },
        },
      },
      MuiTooltip: {
        styleOverrides: {
          tooltip: {
            borderRadius: 10,
            fontSize: '0.76rem',
            padding: '6px 11px',
            backgroundColor: isDark ? '#323842' : '#1f2937',
          },
          arrow: {
            color: isDark ? '#323842' : '#1f2937',
          },
        },
      },
      MuiCheckbox: {
        defaultProps: {
          icon: React.createElement(Md3CheckboxUnchecked),
          checkedIcon: React.createElement(Md3CheckboxChecked),
          indeterminateIcon: React.createElement(Md3CheckboxIndeterminate),
        },
        styleOverrides: {
          root: {
            borderRadius: 9999,
            padding: 6,
            transition: 'background-color 150ms ease, transform 120ms ease',
            '&:active': {
              transform: 'scale(0.92)',
            },
          },
        },
      },
      MuiToggleButtonGroup: {
        styleOverrides: {
          root: {
            borderRadius: 9999,
            backgroundColor: isDark ? tokens.surfaceLow : tokens.surfaceLowest,
            padding: 3,
            gap: 2,
          },
          grouped: {
            border: 'none',
            borderRadius: '9999px !important',
            margin: 0,
          },
        },
      },
      MuiToggleButton: {
        styleOverrides: {
          root: {
            textTransform: 'none',
            fontWeight: 500,
            padding: '4px 12px',
            fontSize: '0.81rem',
            borderRadius: '9999px',
            border: 'none',
            '&.Mui-selected': {
              backgroundColor: tokens.secondaryContainer,
              color: tokens.onSecondaryContainer,
              fontWeight: 600,
              '&:hover': {
                backgroundColor: tokens.secondaryContainer,
              },
            },
          },
        },
      },
      MuiAlert: {
        styleOverrides: {
          root: {
            borderRadius: 16,
            fontWeight: 500,
          },
        },
      },
    },
  });
}
