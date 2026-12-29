import CreateNewFolderOutlinedIcon from '@mui/icons-material/CreateNewFolderOutlined'
import { Alert, Box, Button, DialogActions, DialogContent, TextField } from '@mui/material'
import { useState } from 'react'

import AppDialog from '../../app/AppDialog'

function focusInput(input: HTMLInputElement | null) {
    input?.focus()
}

export default function NewFolderDialog({
    path,
    onClose,
    create,
}: {
    path: string
    onClose: () => void
    create: (name: string) => Promise<void>
}) {
    const [name, setName] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    async function submit() {
        if (busy || !name.trim()) return
        setBusy(true)
        try {
            await create(name)
            onClose()
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : String(reason))
            setBusy(false)
        }
    }
    return (
        <AppDialog
            compact
            open
            maxWidth="xs"
            title="新建文件夹"
            icon={CreateNewFolderOutlinedIcon}
            onClose={busy ? undefined : onClose}
        >
            <Box
                component="form"
                onSubmit={event => {
                    event.preventDefault()
                    void submit()
                }}
            >
                <DialogContent>
                    <TextField
                        fullWidth
                        label="文件夹名称"
                        value={name}
                        disabled={busy}
                        onChange={event => setName(event.target.value)}
                        inputRef={focusInput}
                        helperText={'创建位置　' + path}
                    />
                    {error && (
                        <Alert severity="error" sx={{ mt: 1 }}>
                            {error}
                        </Alert>
                    )}
                </DialogContent>
                <DialogActions>
                    <Button disabled={busy} onClick={onClose}>
                        取消
                    </Button>
                    <Button type="submit" variant="contained" disabled={busy || !name.trim()}>
                        新建
                    </Button>
                </DialogActions>
            </Box>
        </AppDialog>
    )
}
