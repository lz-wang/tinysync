import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'

import {
    type ShareResponse,
    createAPIToken,
    deleteShare,
    listShares,
    listAPITokens,
    shareEntryURL,
} from '../api'
import { copyText } from '../app/clipboard'
import { ToastProvider } from '../app/toast'
import SharesPage from './SharesPage'
import TokensPage from './TokensPage'

vi.mock(import('../app/clipboard'), () => ({ copyText: vi.fn<typeof copyText>() }))

vi.mock(import('../api'), async importOriginal => ({
    ...(await importOriginal()),
    listShares: vi.fn<typeof listShares>(),
    deleteShare: vi.fn<typeof deleteShare>(),
    listAPITokens: vi.fn<typeof listAPITokens>(),
    createAPIToken: vi.fn<typeof createAPIToken>(),
}))

afterEach(() => {
    cleanup()
    vi.clearAllMocks()
})

function share(id: string): ShareResponse {
    return {
        id,
        name: id,
        local_path: '/example/' + id,
        slug: id,
        is_dir: true,
        enabled: true,
        created_at: '',
        updated_at: '',
        expires_at: '',
    }
}
function click(name: string) {
    const button = screen.getByRole('button', { name })
    button.focus()
    fireEvent.click(button)
}

it('共享可通过完整链接搜索，批量删除失败时仅保留失败项供重试', async () => {
    const first = share('alpha'),
        second = share('beta')
    vi.mocked(listShares).mockResolvedValue([first, second])
    vi.mocked(deleteShare)
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(new Error('test'))
        .mockResolvedValueOnce(undefined)
    render(
        <MemoryRouter>
            <ToastProvider>
                <SharesPage />
            </ToastProvider>
        </MemoryRouter>,
    )
    const search = await screen.findByRole('searchbox')
    fireEvent.change(search, { target: { value: shareEntryURL(first) } })
    expect(screen.queryByText('beta')).toBeNull()
    fireEvent.change(search, { target: { value: '' } })
    click('批量选择')
    fireEvent.click(screen.getByRole('checkbox', { name: '选择本页' }))
    click('批量删除')
    expect(deleteShare).not.toHaveBeenCalled()
    click('删除')
    await screen.findByText(/确定删除 1 个共享/)
    expect(screen.queryByText('alpha')).toBeNull()
    click('删除')
    await screen.findByText('暂无共享')
    expect(vi.mocked(deleteShare).mock.calls).toEqual([['alpha'], ['beta'], ['beta']])
})
it('令牌按前缀搜索，已撤销令牌仅保留详情入口', async () => {
    vi.mocked(listAPITokens).mockResolvedValue([
        {
            id: '1',
            name: '监控',
            prefix: 'ts_alpha',
            scopes: ['read'],
            created_at: '',
            last_used_at: '',
            expires_at: '',
            revoked_at: '',
        },
        {
            id: '2',
            name: '归档',
            prefix: 'ts_beta',
            scopes: ['write'],
            created_at: '',
            last_used_at: '',
            expires_at: '',
            revoked_at: '2026-01-01T00:00:00Z',
        },
    ])
    render(
        <ToastProvider>
            <TokensPage />
        </ToastProvider>,
    )
    const search = await screen.findByRole('searchbox')
    expect(screen.getByText('只读')).toBeTruthy()
    expect(screen.getByText('读写')).toBeTruthy()
    fireEvent.change(search, { target: { value: 'TS_BETA' } })
    expect(screen.queryByText('监控')).toBeNull()
    click('更多操作 归档')
    const menu = within(await screen.findByRole('menu'))
    expect(menu.queryByText('撤销令牌')).toBeNull()
    fireEvent.click(menu.getByText('查看详情'))
    await waitFor(() => expect(screen.getByRole('dialog').textContent).toContain('撤销时间'))
})

it('创建令牌只提供只读和读写，重新打开时默认只读', async () => {
    vi.mocked(listAPITokens).mockResolvedValue([])
    vi.mocked(createAPIToken).mockRejectedValue(new Error('创建失败'))
    render(
        <ToastProvider>
            <TokensPage />
        </ToastProvider>,
    )
    await screen.findByText('暂无 API 令牌')
    click('创建令牌')
    const group = within(await screen.findByRole('radiogroup', { name: '令牌权限' }))
    expect(group.getAllByRole('radio')).toHaveLength(2)
    expect(group.getByRole('radio', { name: /只读/, checked: true })).toBeTruthy()
    fireEvent.click(group.getByRole('radio', { name: /读写/ }))
    expect(group.getByRole('radio', { name: /只读/, checked: false })).toBeTruthy()
    fireEvent.change(screen.getByRole('textbox', { name: /名称/ }), { target: { value: '同步' } })
    click('创建')
    await screen.findByText('创建失败')
    expect(createAPIToken).toHaveBeenCalledWith({ name: '同步', scopes: ['write'] })
    click('取消')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    click('创建令牌')
    expect(await screen.findByRole('radio', { name: /只读/, checked: true })).toBeTruthy()
    fireEvent.change(screen.getByRole('textbox', { name: /名称/ }), { target: { value: '查询' } })
    click('创建')
    await screen.findByText('创建失败')
    expect(createAPIToken).toHaveBeenCalledWith({ name: '查询', scopes: ['read'] })
})

it('MCP 模板只含占位符，含完整令牌的配置仅在创建后可复制', async () => {
    vi.mocked(listAPITokens).mockResolvedValue([])
    vi.mocked(copyText).mockResolvedValue(undefined)
    vi.mocked(createAPIToken).mockResolvedValue({
        api_token: {
            id: '1',
            name: '客户端',
            prefix: 'ts_example',
            scopes: ['read'],
            created_at: '',
            last_used_at: '',
            expires_at: '',
            revoked_at: '',
        },
        raw_token: 'ts_example_secret',
    })
    render(
        <ToastProvider>
            <TokensPage />
        </ToastProvider>,
    )
    await screen.findByText('暂无 API 令牌')
    const endpoint = window.location.origin + '/mcp'
    click('复制 MCP 地址')
    expect(copyText).toHaveBeenCalledWith(endpoint)
    click('查看连接配置')
    await screen.findByRole('dialog')
    click('复制配置模板')
    const template = JSON.parse(vi.mocked(copyText).mock.lastCall![0])
    expect(template.mcpServers.tinysync).toEqual({
        type: 'http',
        url: endpoint,
        headers: { Authorization: 'Bearer <TINYSYNC_API_TOKEN>' },
    })
    click('关闭')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    click('创建令牌')
    fireEvent.change(await screen.findByRole('textbox', { name: /名称/ }), {
        target: { value: '客户端' },
    })
    click('创建')
    await screen.findByText('ts_example_secret')
    expect(copyText).toHaveBeenCalledTimes(2)
    click('复制 MCP 配置')
    const config = JSON.parse(vi.mocked(copyText).mock.lastCall![0])
    expect(config.mcpServers.tinysync.headers.Authorization).toBe('Bearer ts_example_secret')
    click('我已保存，关闭')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    click('查看连接配置')
    expect((await screen.findByRole('dialog')).textContent).not.toContain('ts_example_secret')
    expect(screen.queryByRole('button', { name: '复制 MCP 配置' })).toBeNull()
})
