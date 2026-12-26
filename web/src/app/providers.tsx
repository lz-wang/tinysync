import { CssBaseline, createTheme, ThemeProvider, useMediaQuery } from '@mui/material'
import {
    createContext,
    type ReactNode,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useState,
} from 'react'

import { ToastProvider } from './toast'

export type ThemePreference = 'light' | 'dark' | 'system'
interface ColorMode {
    preference: ThemePreference
    setPreference: (preference: ThemePreference) => void
}
const ColorModeContext = createContext<ColorMode | null>(null)
const storageKey = 'tinysync-theme-mode'
export function useColorMode(): ColorMode {
    const context = useContext(ColorModeContext)
    if (context === null) throw new Error('useColorMode must be used within Providers')
    return context
}
export function Providers({ children }: { children: ReactNode }) {
    const prefersDark = useMediaQuery('(prefers-color-scheme: dark)')
    const [preference, setPreferenceState] = useState<ThemePreference>(() => {
        const saved = window.localStorage.getItem(storageKey)
        return saved === 'light' || saved === 'dark' ? saved : 'system'
    })
    const mode = preference === 'system' ? (prefersDark ? 'dark' : 'light') : preference
    useEffect(() => {
        document.documentElement.style.colorScheme = mode
    }, [mode])
    const setPreference = useCallback((value: ThemePreference) => {
        if (value === 'system') window.localStorage.removeItem(storageKey)
        else window.localStorage.setItem(storageKey, value)
        setPreferenceState(value)
    }, [])
    const value = useMemo(() => ({ preference, setPreference }), [preference, setPreference])
    const theme = useMemo(
        () =>
            createTheme({
                motion: { reducedMotion: 'system' },
                palette: {
                    divider: mode === 'dark' ? '#29374c' : '#dce3ee',
                    text:
                        mode === 'dark'
                            ? { primary: '#f0f4fa', secondary: '#9caec5' }
                            : { primary: '#19273d', secondary: '#52637a' },
                    mode,
                    primary: { main: mode === 'dark' ? '#92b7ff' : '#215dc1' },
                    ...(mode === 'dark'
                        ? {
                              success: { main: '#4ade80' },
                              error: { main: '#f87171' },
                              info: { main: '#38bdf8' },
                              warning: { main: '#fbbf24' },
                              action: { hover: '#1e2b40' },
                          }
                        : {}),
                    background:
                        mode === 'dark'
                            ? { default: '#0b1120', paper: '#151f30' }
                            : { default: '#f3f6fc', paper: '#ffffff' },
                },
                shape: { borderRadius: 8 },
                typography: {
                    h6: { fontSize: '1.375rem', fontWeight: 600 },
                    button: { textTransform: 'none', fontWeight: 600 },
                    subtitle2: { fontWeight: 600 },
                    fontFamily:
                        'ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
                },
                components: {
                    MuiTablePagination: {
                        defaultProps: {
                            labelDisplayedRows: ({ from, to, count }) =>
                                `${from}–${to} / 共 ${count} 条`,
                            labelRowsPerPage: '每页',
                            getItemAriaLabel: type =>
                                ({
                                    first: '首页',
                                    last: '末页',
                                    next: '下一页',
                                    previous: '上一页',
                                })[type],
                        },
                    },
                    MuiButton: {
                        defaultProps: { disableElevation: true },
                        styleOverrides: {
                            root: { borderRadius: 8 },
                            contained: {
                                '&.MuiButton-colorPrimary:not(.Mui-disabled)': {
                                    backgroundColor: mode === 'dark' ? '#3866ce' : '#215dc1',
                                    color: '#fff',
                                    '&:hover': { backgroundColor: '#2852b2' },
                                },
                            },
                            sizeMedium: { minHeight: 40 },
                        },
                    },
                    MuiCard: { styleOverrides: { root: { borderRadius: 12 } } },
                    MuiDialog: { styleOverrides: { paper: { borderRadius: 12 } } },
                    MuiMenu: { styleOverrides: { paper: { borderRadius: 10 } } },
                    MuiTableCell: {
                        styleOverrides: {
                            head: {
                                backgroundColor: mode === 'dark' ? '#1d2a40' : '#eaf0fa',
                                fontWeight: 600,
                            },
                        },
                    },
                    // MUI Snackbar 出厂默认在左下角；产品约定 toast 默认右下角，
                    // 在这里单点声明，个别场景可在调用点覆盖。
                    MuiSnackbar: {
                        defaultProps: { anchorOrigin: { vertical: 'bottom', horizontal: 'right' } },
                    },
                },
            }),
        [mode],
    )
    return (
        <ColorModeContext.Provider value={value}>
            <ThemeProvider theme={theme}>
                <CssBaseline />
                <ToastProvider>{children}</ToastProvider>
            </ThemeProvider>
        </ColorModeContext.Provider>
    )
}
