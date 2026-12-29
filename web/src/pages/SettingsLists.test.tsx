import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'

import { type ShareResponse, deleteShare, listShares, listAPITokens, shareEntryURL } from '../api'
import { ToastProvider } from '../app/toast'
import SharesPage from './SharesPage'
import TokensPage from './TokensPage'

vi.mock(import('../api'), async importOriginal => ({
    ...(await importOriginal()),
    listShares: vi.fn<typeof listShares>(),
    deleteShare: vi.fn<typeof deleteShare>(),
    listAPITokens: vi.fn<typeof listAPITokens>(),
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
            scopes: ['run'],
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
    fireEvent.change(await screen.findByRole('searchbox'), { target: { value: 'TS_BETA' } })
    expect(screen.queryByText('监控')).toBeNull()
    click('更多操作 归档')
    const menu = within(await screen.findByRole('menu'))
    expect(menu.queryByText('撤销令牌')).toBeNull()
    fireEvent.click(menu.getByText('查看详情'))
    await waitFor(() => expect(screen.getByRole('dialog').textContent).toContain('撤销时间'))
})
