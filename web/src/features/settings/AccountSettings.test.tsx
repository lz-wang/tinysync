import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'

import { fetchServerSettings, updateServerSettings, updateProfile } from '../../api'
import { copyText } from '../../app/clipboard'
import { Providers } from '../../app/providers'
import AccountSettings from './AccountSettings'

vi.mock('../../api', () => ({
    fetchServerSettings: vi
        .fn<typeof fetchServerSettings>()
        .mockResolvedValue({ server_name: 'TinySync', published_url: '' }),
    updateServerSettings: vi.fn<typeof updateServerSettings>(),
    fetchVersion: async () => ({ version: 'dev-test' }),
    updateProfile: vi.fn<typeof updateProfile>(),
}))
vi.mock('../../app/clipboard', () => ({ copyText: vi.fn<typeof copyText>() }))
vi.mock('../auth/AuthProvider', () => ({
    useAuth: () => ({
        username: 'admin',
        avatar: 'data:image/png;base64,AA==',
        refreshProfile: vi.fn<() => Promise<void>>(),
    }),
}))

function page() {
    return render(
        <MemoryRouter>
            <Providers>
                <AccountSettings />
            </Providers>
        </MemoryRouter>,
    )
}
function click(name: string) {
    const button = screen.getByRole('button', { name })
    button.focus()
    fireEvent.click(button)
}
afterEach(() => {
    cleanup()
    localStorage.clear()
    vi.clearAllMocks()
})

it('移除头像后仅在确认时更新账号', async () => {
    page()
    await screen.findByText('dev-test')
    click('编辑头像')
    click('移除头像')
    expect(updateProfile).not.toHaveBeenCalled()
    click('保存')
    await waitFor(() => expect(updateProfile).toHaveBeenCalledWith({ avatar: '' }))
})

it('保存服务器配置后重新读取，复制仍使用当前访问地址', async () => {
    const saved = { server_name: '测试实例', published_url: 'https://example.test' }
    vi.mocked(updateServerSettings)
        .mockRejectedValueOnce(new Error('请输入 HTTP 地址'))
        .mockResolvedValueOnce(saved)

    const view = page()
    await screen.findByText('dev-test')
    click('深色')
    click('编辑服务器信息')
    fireEvent.change(screen.getByLabelText('服务器名称'), { target: { value: '测试实例' } })
    const address = screen.getByLabelText('对外发布地址')
    fireEvent.change(address, { target: { value: 'file:///example' } })
    click('保存')
    expect((await screen.findByRole('alert')).textContent).toContain('HTTP')
    fireEvent.change(address, { target: { value: 'https://example.test' } })
    click('保存')
    await screen.findByText('测试实例')
    expect(updateServerSettings).toHaveBeenLastCalledWith(saved)
    view.unmount()
    vi.mocked(fetchServerSettings).mockResolvedValueOnce(saved)
    page()
    await screen.findByText('测试实例')
    expect(screen.getByRole('button', { name: '深色' }).getAttribute('aria-pressed')).toBe('true')
    click('复制服务器地址')
    await waitFor(() => expect(copyText).toHaveBeenCalledWith(window.location.origin))
})
