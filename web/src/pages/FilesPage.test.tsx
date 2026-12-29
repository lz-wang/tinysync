import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'

import { listLocalFiles, listRemoteFiles } from '../api'
import { ToastProvider } from '../app/toast'
import FilesPage from './FilesPage'
vi.mock('../api', async importOriginal => ({
    ...(await importOriginal<typeof import('../api')>()),
    listJobs: async () => [
        { id: 'job', name: '本地备份', config: { source_id: 'source', local_root: '/backup' } },
    ],
    listSources: async () => [{ id: 'source', name: '图片', type: 'local', enabled: true }],
    listShares: async () => [],
    listLocalFiles: vi.fn<typeof listLocalFiles>(),
    listRemoteFiles: vi.fn<typeof listRemoteFiles>(),
}))
afterEach(() => {
    cleanup()
    vi.clearAllMocks()
})
it.each([
    ['/files', 'job', listLocalFiles],
    ['/files?tab=remote', 'source', listRemoteFiles],
] as const)('从 %s 自动选择资源，进入目录再返回', async (url, id, load) => {
    vi.mocked(load).mockImplementation(async (_, path = '/') => ({
        path,
        next_cursor: '',
        entries:
            path === '/'
                ? [{ name: '相册', path: '/相册', kind: 'directory', size: 0, modified_at: null }]
                : [
                      {
                          name: '照片.jpg',
                          path: '/相册/照片.jpg',
                          kind: 'file',
                          size: 123,
                          modified_at: null,
                      },
                  ],
    }))
    render(
        <MemoryRouter initialEntries={[url]}>
            <ToastProvider>
                <FilesPage />
            </ToastProvider>
        </MemoryRouter>,
    )
    fireEvent.click(await screen.findByRole('button', { name: '相册' }))
    expect(await screen.findByText('照片.jpg')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '上一级' }))
    expect(await screen.findByRole('button', { name: '相册' })).toBeTruthy()
    expect(vi.mocked(load).mock.calls.map(([resource, path]) => [resource, path])).toEqual([
        [id, '/'],
        [id, '/相册'],
        [id, '/'],
    ])
})
