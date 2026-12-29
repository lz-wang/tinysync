import Close from '@mui/icons-material/CloseRounded'
import { Box, Dialog, DialogTitle, IconButton, type DialogProps, type SvgIcon } from '@mui/material'

type Props = Omit<DialogProps, 'title' | 'onClose'> & {
    title: string
    icon: typeof SvgIcon
    onClose?: () => void
    compact?: boolean
    tone?: 'primary' | 'secondary' | 'error' | 'success' | 'warning'
}

export default function AppDialog({
    title,
    icon: Icon,
    onClose,
    children,
    compact = false,
    tone = 'primary',
    sx = [],
    ...props
}: Props) {
    return (
        <Dialog
            fullWidth
            {...props}
            onClose={onClose}
            sx={[
                {
                    '& .MuiBackdrop-root': {
                        backdropFilter: 'blur(4px)',
                        bgcolor: 'rgba(0,0,0,.54)',
                    },
                    '& .MuiDialog-container': {
                        alignItems: { xs: compact ? 'center' : 'flex-end', sm: 'center' },
                    },
                    '& .MuiDialog-paper': {
                        backgroundImage: 'none',
                        border: 1,
                        borderColor: 'divider',
                        overflowWrap: 'anywhere',
                        width: '100%',
                        m: { xs: compact ? 2 : 0, sm: 3 },
                        borderRadius: { xs: compact ? '16px' : '20px 20px 0 0', sm: '16px' },
                        maxHeight: { xs: 'calc(100dvh - 24px)', sm: 'calc(100dvh - 48px)' },
                        '&.MuiDialog-paperWidthXs': { maxWidth: compact ? 436 : 490 },
                        '&.MuiDialog-paperWidthSm': { maxWidth: 660 },
                        '& > form': { display: 'flex', flexDirection: 'column', minHeight: 0 },
                        ...(!compact && {
                            '&::before': {
                                content: '""',
                                display: { xs: 'block', sm: 'none' },
                                width: 40,
                                height: 4,
                                flexShrink: 0,
                                borderRadius: 2,
                                bgcolor: 'action.disabled',
                                mx: 'auto',
                                mt: 1,
                            },
                        }),
                    },
                    '& .MuiDialog-paper .MuiDialogContent-root': {
                        p: { xs: 2, sm: 3 },
                        border: 0,
                        overscrollBehavior: 'contain',
                    },
                    '& .MuiDialogContent-root .MuiFormControl-root': { minWidth: 0 },
                    '& .MuiFormControl-root > .MuiInputLabel-outlined': {
                        position: 'static',
                        transform: 'none',
                        maxWidth: '100%',
                        mb: 0.7,
                        fontSize: 13,
                        fontWeight: 600,
                        color: 'text.primary',
                        '&.Mui-error': { color: 'error.main' },
                        '&.Mui-focused': { color: 'primary.main' },
                    },
                    '& .MuiOutlinedInput-notchedOutline legend': { width: 0 },
                    '& .MuiOutlinedInput-root': {
                        bgcolor: 'background.default',
                        minHeight: 42,
                        fontSize: 14,
                    },
                    '& .MuiOutlinedInput-input:not(textarea)': { py: 1.25 },
                    '& .MuiAutocomplete-inputRoot .MuiAutocomplete-input': { py: 0.25 },
                    '& .MuiFormHelperText-root': { mx: 0, mt: 0.6, lineHeight: 1.45 },
                    '& .MuiDialogActions-root': {
                        borderTop: 1,
                        borderColor: 'divider',
                        px: { xs: 2, sm: 3 },
                        py: 1.75,
                        pb: 'calc(14px + env(safe-area-inset-bottom))',
                        flexWrap: 'wrap',
                        rowGap: 1,
                        '& .MuiButton-text:not(.MuiButton-colorError)': {
                            color: 'text.primary',
                            border: 1,
                            borderColor: 'divider',
                            px: 1.5,
                        },
                    },
                },
                ...(Array.isArray(sx) ? sx : [sx]),
            ]}
        >
            <DialogTitle
                sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1.25,
                    px: { xs: 2, sm: 3 },
                    py: 1.75,
                    fontSize: 18,
                    borderBottom: 1,
                    borderColor: 'divider',
                }}
            >
                <Box
                    component="span"
                    sx={{
                        display: 'grid',
                        placeItems: 'center',
                        flexShrink: 0,
                        width: 36,
                        height: 36,
                        borderRadius: 1.5,
                        color: tone + '.main',
                        bgcolor: t => t.alpha(t.palette[tone].main, 0.12),
                    }}
                >
                    <Icon fontSize="small" />
                </Box>
                <Box component="span" sx={{ flex: 1, minWidth: 0 }}>
                    {title}
                </Box>
                <IconButton aria-label="关闭弹窗" disabled={!onClose} onClick={onClose} edge="end">
                    <Close fontSize="small" />
                </IconButton>
            </DialogTitle>
            {children}
        </Dialog>
    )
}
