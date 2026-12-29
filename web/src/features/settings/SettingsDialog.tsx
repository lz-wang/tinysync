import { Dialog, type DialogProps } from '@mui/material'

export default function SettingsDialog({ sx = [], ...props }: DialogProps) {
    return (
        <Dialog
            {...props}
            sx={[
                {
                    '& .MuiDialog-paper': {
                        backgroundImage: 'none',
                        border: 1,
                        borderColor: 'divider',
                        borderRadius: 2,
                        m: { xs: 1.5, sm: 4 },
                        width: { xs: 'calc(100% - 24px)', sm: 'calc(100% - 64px)' },
                        overflowWrap: 'anywhere',
                    },
                    '& .MuiDialogTitle-root': { fontSize: 19, px: { xs: 2, sm: 3 } },
                    '& .MuiDialogContent-root': { px: { xs: 2, sm: 3 } },
                    '& .MuiDialogActions-root': { px: { xs: 2, sm: 3 }, pb: 2 },
                    '& .MuiOutlinedInput-root': { bgcolor: 'background.default' },
                },
                ...(Array.isArray(sx) ? sx : [sx]),
            ]}
        />
    )
}
