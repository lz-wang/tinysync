import ExpandMore from '@mui/icons-material/ExpandMore'
import { Box, Stack, Typography } from '@mui/material'
import type { ReactNode } from 'react'

export function DialogOptions({
    label,
    summary,
    invalid,
    children,
}: {
    label: string
    summary: string
    invalid?: boolean
    children: ReactNode
}) {
    return (
        <Box
            component="details"
            open={invalid || undefined}
            sx={{
                gridColumn: '1 / -1',
                borderTop: 1,
                borderColor: 'divider',
                '&[open] > summary svg': { transform: 'rotate(180deg)' },
            }}
        >
            <Box
                component="summary"
                sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1,
                    pt: 1.75,
                    cursor: 'pointer',
                    '&::-webkit-details-marker': { display: 'none' },
                }}
            >
                <Typography component="span" variant="subtitle2">
                    {label}
                </Typography>
                <Typography
                    component="span"
                    variant="caption"
                    color="text.secondary"
                    sx={{ flex: 1 }}
                >
                    {summary}
                </Typography>
                <ExpandMore fontSize="small" />
            </Box>
            <Stack spacing={2} sx={{ pt: 2 }}>
                {children}
            </Stack>
        </Box>
    )
}
