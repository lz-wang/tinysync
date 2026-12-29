import MoreHoriz from '@mui/icons-material/MoreHoriz'
import { DialogContent, Menu, MenuList, useMediaQuery } from '@mui/material'
import type { ReactNode } from 'react'

import AppDialog from './AppDialog'

export default function ActionMenu({
    anchor,
    name,
    onClose,
    children,
    compact,
}: {
    anchor: HTMLElement | null
    name: string
    onClose: () => void
    children: ReactNode
    compact?: boolean
}) {
    const phone = useMediaQuery('(max-width: 599px)')
    if (compact ?? phone)
        return (
            <AppDialog
                open={!!anchor}
                title={name}
                icon={MoreHoriz}
                onClose={onClose}
                maxWidth="xs"
            >
                <DialogContent>
                    <MenuList
                        disablePadding
                        sx={{ '& .MuiMenuItem-root': { minHeight: 48, borderRadius: 1.25 } }}
                    >
                        {children}
                    </MenuList>
                </DialogContent>
            </AppDialog>
        )
    return (
        <Menu
            anchorEl={anchor}
            open={!!anchor}
            onClose={onClose}
            slotProps={{
                paper: {
                    sx: {
                        minWidth: 164,
                        border: 1,
                        borderColor: 'divider',
                        backgroundImage: 'none',
                        p: 0.5,
                        '& .MuiMenuItem-root': { borderRadius: 1, minHeight: 40 },
                    },
                },
            }}
        >
            {children}
        </Menu>
    )
}
