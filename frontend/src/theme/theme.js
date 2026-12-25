import { createTheme } from '@mui/material/styles';

/**
 * Cool-toned Material Design theme:
 * - Standard 4px corner radius for inputs/selects matching Material Menu popovers
 * - Clamped input font size & generous line-height so text never overflows compact inputs
 */
export function buildAppTheme(resolvedMode = 'light') {
  const isDark = resolvedMode === 'dark';

  return createTheme({
    palette: {
      mode: resolvedMode,
      primary: {
        main: isDark ? '#4fc3f7' : '#0288d1',
        light: '#81d4fa',
        dark: '#01579b',
      },
      secondary: {
        main: isDark ? '#90a4ae' : '#03a9f4',
      },
      background: isDark
        ? {
            default: '#14171a',
            paper: '#1d2126',
          }
        : {
            default: '#f7fafc',
            paper: '#ffffff',
          },
      divider: isDark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(15, 23, 42, 0.1)',
    },
    shape: {
      borderRadius: 4,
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
      h6: { fontWeight: 600, fontSize: '1.05rem' },
    },
    components: {
      MuiButton: {
        styleOverrides: {
          root: {
            textTransform: 'none',
            fontWeight: 500,
            borderRadius: 4,
            fontSize: 'max(12.5px, 0.84rem)',
            transition: 'background-color 150ms ease, border-color 150ms ease',
          },
        },
      },
      MuiOutlinedInput: {
        styleOverrides: {
          root: {
            borderRadius: 4,
            fontSize: 'max(13px, 0.86rem)',
          },
          input: {
            fontSize: 'max(13px, 0.86rem)',
            lineHeight: 1.45,
          },
          inputSizeSmall: {
            padding: '7.5px 10px',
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
            borderRadius: 8,
            outline: 'none',
          },
        },
      },
    },
  });
}
