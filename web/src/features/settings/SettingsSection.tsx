import { Box, Stack, Typography } from '@mui/material'
import type { ReactNode } from 'react'
export default function SettingsSection({
    title,
    children,
    action,
}: {
    title: string
    children: ReactNode
    action?: ReactNode
}) {
    return (
        <Stack component="section" spacing={1.5}>
            <Stack direction="row" sx={{ alignItems: 'center', minHeight: 38, gap: 1.25 }}>
                <Typography component="h2" sx={{ fontWeight: 600, fontSize: 19 }}>
                    {title}
                </Typography>
                <Box sx={{ flex: 1 }} />
                {action}
            </Stack>
            {children}
        </Stack>
    )
}
