import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import {
    createAPIToken,
    createShare,
    inspectImage,
    listAPITokens,
    listRemoteTags,
    listShares,
    type ShareResponse,
    shareEntryURL,
} from '../api'
import { ToastProvider } from '../app/toast'
import ReadOnlyFileManager from '../features/files/ReadOnlyFileManager'
import ShareDialog from '../features/files/ShareDialog'
import { RemoteImagesPanel } from '../features/images/RemoteImagesPanel'
import { mcpConfig } from '../features/tokens/mcp'
import SharesPage from './SharesPage'
import TokensPage from './TokensPage'

vi.mock(import('../api'), async importOriginal => ({
    ...(await importOriginal()),
    createAPIToken: vi.fn<typeof createAPIToken>(),
    createShare: vi.fn<typeof createShare>(),
    inspectImage: vi.fn<typeof inspectImage>(),
    listAPITokens: vi.fn<typeof listAPITokens>(),
    listRemoteTags: vi.fn<typeof listRemoteTags>(),
    listShares: vi.fn<typeof listShares>(),
}))

const command = vi.fn<() => boolean>()
beforeEach(() => {
    Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => Promise.reject(new Error('blocked')) },
    })
    Object.defineProperty(document, 'execCommand', {
        configurable: true,
        value: command.mockReturnValue(false),
    })
})
afterEach(() => {
    cleanup()
    vi.clearAllMocks()
    Reflect.deleteProperty(navigator, 'clipboard')
    Reflect.deleteProperty(document, 'execCommand')
})

function click(name: string) {
    const button = screen.getByRole('button', { name })
    button.focus()
    fireEvent.click(button)
}

it('令牌弹窗内复制配置时选中全文。再次复制失败后显示完整配置，关闭时清除', async () => {
    vi.mocked(listAPITokens).mockResolvedValue([])
    const raw = 'ts_test_secret'
    vi.mocked(createAPIToken).mockResolvedValue({
        api_token: {
            id: '1',
            name: '客户端',
            prefix: 'ts_test',
            scopes: ['read'],
            created_at: '',
            last_used_at: '',
            expires_at: '',
            revoked_at: '',
        },
        raw_token: raw,
    })
    render(
        <ToastProvider>
            <TokensPage />
        </ToastProvider>,
    )
    await screen.findByText('暂无 API 令牌')
    click('创建令牌')
    fireEvent.change(await screen.findByRole('textbox', { name: /名称/ }), {
        target: { value: '客户端' },
    })
    click('创建')
    await screen.findByText(raw)
    let copied = ''
    command.mockImplementationOnce(() => {
        const active = document.activeElement
        if (!(active instanceof HTMLTextAreaElement) || !active.closest('[role="dialog"]'))
            return false
        copied = active.value.slice(active.selectionStart, active.selectionEnd)
        return true
    })
    click('复制 MCP 配置')
    await screen.findByText('MCP 配置已复制')
    expect(copied).toBe(mcpConfig(raw))
    expect(screen.queryByRole('textbox', { name: '手动复制 MCP 配置' })).toBeNull()
    click('复制 MCP 配置')
    await screen.findByText('自动复制失败，请手动复制MCP 配置')
    expect(screen.queryByText('MCP 配置已复制')).toBeNull()
    const field = await screen.findByRole('textbox', { name: '手动复制 MCP 配置' })
    expect(field).toHaveProperty('value', copied)
    expect(field).toHaveProperty('readOnly', true)
    expect(command).toHaveBeenCalledTimes(2)
    click('我已保存，关闭')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(document.body.textContent).not.toContain(raw)
    expect(screen.queryByDisplayValue(copied)).toBeNull()
})

const share: ShareResponse = {
    id: '1',
    name: '照片',
    slug: 'photos',
    local_path: '/photos',
    is_dir: true,
    enabled: true,
    created_at: '',
    updated_at: '',
    expires_at: '',
}

it('创建共享后复制失败时保留可选的公开链接', async () => {
    vi.mocked(createShare).mockResolvedValue(share)
    // 模拟打开对话框前的触发按钮，供 MUI 关闭时恢复焦点。
    render(<button type="button">创建共享</button>)
    screen.getByRole('button', { name: '创建共享' }).focus()
    render(
        <ToastProvider>
            <ShareDialog open jobId="job" targetPath="/" onClose={() => {}} onCreated={() => {}} />
        </ToastProvider>,
    )
    click('共享')
    const field = await screen.findByRole('textbox', { name: '公开链接' })
    click('复制公开链接')
    await screen.findByText('自动复制失败，请手动复制公开链接')
    expect(field).toHaveProperty('value', shareEntryURL(share))
    expect(screen.queryByText(/已复制/)).toBeNull()
})

it('共享列表复制失败后提供完整链接', async () => {
    vi.mocked(listShares).mockResolvedValue([share])
    render(
        <MemoryRouter>
            <ToastProvider>
                <SharesPage />
            </ToastProvider>
        </MemoryRouter>,
    )
    await screen.findByText('照片')
    click('复制 照片 的链接')
    expect(await screen.findByRole('textbox', { name: '共享链接' })).toHaveProperty(
        'value',
        shareEntryURL(share),
    )
    expect(screen.queryByText(/已复制/)).toBeNull()
})

it('路径栏复制失败后提供完整相对路径', async () => {
    const path = '/备份/相册/原片'
    render(
        <ToastProvider>
            <ReadOnlyFileManager
                resourceLabel="来源"
                resourceId="id"
                resources={[{ id: 'id', label: '相册' }]}
                path={path}
                onResourceChange={() => {}}
                onPathChange={() => {}}
                load={async () => ({ entries: [], nextCursor: '' })}
                downloadURL={() => ''}
            />
        </ToastProvider>,
    )
    await screen.findByText('目录为空')
    click('复制当前相对路径')
    expect(await screen.findByRole('textbox', { name: '当前相对路径' })).toHaveProperty(
        'value',
        path,
    )
    expect(screen.queryByText(/已复制/)).toBeNull()
})

it('镜像 JSON 复制失败时明确提示手动复制并保留完整原文', async () => {
    const manifest = { schemaVersion: 2, layers: [] }
    vi.mocked(listRemoteTags).mockResolvedValue({
        items: ['latest'],
        has_more: false,
        scanned: 1,
        scan_limit_reached: false,
    })
    vi.mocked(inspectImage).mockResolvedValue({
        image: 'example:latest',
        result: { ref: 'example:latest', tag: 'latest', mirror: '', is_index: false, manifest },
    })
    render(
        <ToastProvider>
            <RemoteImagesPanel onAddToTask={() => {}} />
        </ToastProvider>,
    )
    fireEvent.change(screen.getByLabelText('镜像仓库'), { target: { value: 'example' } })
    click('查询镜像')
    await waitFor(() =>
        expect(screen.getByRole('button', { name: '查看元信息' })).toHaveProperty(
            'disabled',
            false,
        ),
    )
    click('查看元信息')
    const dialog = await screen.findByRole('dialog')
    click('复制镜像 JSON')
    await screen.findByText('自动复制失败，请手动复制镜像 JSON')
    expect(command).toHaveBeenCalledWith('copy')
    expect(dialog.querySelector('code')?.textContent).toBe(JSON.stringify(manifest, null, 2))
    expect(screen.queryByText(/已复制/)).toBeNull()
})
