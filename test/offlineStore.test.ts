jest.mock('obsidian')
jest.mock('../src/settings', () => ({
    SettingsData: { enableOfflineMode: true },
}))

// Mock ObsidianApp.vault.adapter and vault.configDir
const mockAdapter = {
    exists: jest.fn(),
    read: jest.fn(),
    write: jest.fn(),
}
jest.mock('../src/main', () => ({
    __esModule: true,
    ObsidianApp: {
        vault: {
            adapter: mockAdapter,
            configDir: '.obsidian',
        },
    },
}))

import OfflineStore from '../src/offlineStore'
import { SettingsData } from '../src/settings'

const kFakeDateNow = new Date(Date.UTC(2025, 0, 15, 12, 0, 0))

describe('OfflineStore', () => {
    beforeEach(() => {
        jest.useFakeTimers().setSystemTime(kFakeDateNow)
        jest.clearAllMocks()
        // Reset internal memory cache
        OfflineStore.invalidateMemoryCache()
        // Reset settings
        ;(SettingsData as any).enableOfflineMode = true
        // Default: file does not exist
        mockAdapter.exists.mockResolvedValue(false)
        mockAdapter.write.mockResolvedValue(undefined)
    })

    describe('isEnabled', () => {
        test('returns true when setting is on', () => {
            SettingsData.enableOfflineMode = true
            expect(OfflineStore.isEnabled()).toBe(true)
        })

        test('returns false when setting is off', () => {
            SettingsData.enableOfflineMode = false
            expect(OfflineStore.isEnabled()).toBe(false)
        })
    })

    describe('saveIssue / getIssue', () => {
        test('saves and retrieves an issue', async () => {
            const issueData = { key: 'PROJ-1', fields: { summary: 'Test' } }

            await OfflineStore.saveIssue('PROJ-1', issueData)

            expect(mockAdapter.write).toHaveBeenCalledTimes(1)
            const writtenData = JSON.parse(mockAdapter.write.mock.calls[0][1])
            expect(writtenData.issues['PROJ-1'].data).toEqual(issueData)
            expect(writtenData.issues['PROJ-1'].savedAt).toBe(kFakeDateNow.getTime())
            expect(writtenData.issues['PROJ-1'].source).toBe('online')

            // getIssue should return from memory cache
            const result = await OfflineStore.getIssue('PROJ-1')
            expect(result).not.toBeNull()
            expect(result.data).toEqual(issueData)
        })

        test('returns null for non-existent key', async () => {
            const result = await OfflineStore.getIssue('NONEXIST-999')
            expect(result).toBeNull()
        })

        test('does nothing when disabled', async () => {
            SettingsData.enableOfflineMode = false
            await OfflineStore.saveIssue('PROJ-1', { key: 'PROJ-1' })
            expect(mockAdapter.write).not.toHaveBeenCalled()

            const result = await OfflineStore.getIssue('PROJ-1')
            expect(result).toBeNull()

            SettingsData.enableOfflineMode = true
        })
    })

    describe('saveSearchResults / getSearchResults', () => {
        test('saves and retrieves search results', async () => {
            const searchData = { issues: [{ key: 'A-1' }], total: 1 }

            await OfflineStore.saveSearchResults('project=A', searchData)

            expect(mockAdapter.write).toHaveBeenCalledTimes(1)
            const writtenData = JSON.parse(mockAdapter.write.mock.calls[0][1])
            expect(writtenData.searchResults['project=A'].data).toEqual(searchData)

            const result = await OfflineStore.getSearchResults('project=A')
            expect(result).not.toBeNull()
            expect(result.data).toEqual(searchData)
        })

        test('returns null for non-existent key', async () => {
            const result = await OfflineStore.getSearchResults('nonexistent query')
            expect(result).toBeNull()
        })
    })

    describe('clear', () => {
        test('clears all data', async () => {
            await OfflineStore.saveIssue('PROJ-1', { key: 'PROJ-1' })
            await OfflineStore.clear()

            // After clear, memory cache is reset — getIssue should read from file
            // Since file doesn't exist after clear (adapter.exists returns false), should return null
            mockAdapter.exists.mockResolvedValue(false)
            const result = await OfflineStore.getIssue('PROJ-1')
            expect(result).toBeNull()
        })
    })

    describe('getStats', () => {
        test('returns correct stats', async () => {
            await OfflineStore.saveIssue('PROJ-1', { key: 'PROJ-1' })
            await OfflineStore.saveIssue('PROJ-2', { key: 'PROJ-2' })
            await OfflineStore.saveSearchResults('query1', { issues: [], total: 0 })

            const stats = await OfflineStore.getStats()
            expect(stats.issueCount).toBe(2)
            expect(stats.searchCount).toBe(1)
        })

        test('returns zero stats for empty store', async () => {
            const stats = await OfflineStore.getStats()
            expect(stats.issueCount).toBe(0)
            expect(stats.searchCount).toBe(0)
            expect(stats.lastFullSync).toBeNull()
        })
    })

    describe('updateLastFullSync', () => {
        test('updates lastFullSync timestamp', async () => {
            await OfflineStore.updateLastFullSync()

            expect(mockAdapter.write).toHaveBeenCalled()
            const writtenData = JSON.parse(mockAdapter.write.mock.calls[0][1])
            expect(writtenData.lastFullSync).toBe(kFakeDateNow.getTime())
        })
    })

    describe('readStore from file', () => {
        test('reads existing store from disk', async () => {
            OfflineStore.invalidateMemoryCache()
            const existingStore = {
                issues: {
                    'EXIST-1': { data: { key: 'EXIST-1' }, savedAt: 1000, source: 'online' },
                },
                searchResults: {} as Record<string, any>,
                lastFullSync: null as number | null,
            }
            mockAdapter.exists.mockResolvedValue(true)
            mockAdapter.read.mockResolvedValue(JSON.stringify(existingStore))

            const result = await OfflineStore.getIssue('EXIST-1')
            expect(result).not.toBeNull()
            expect(result.data.key).toBe('EXIST-1')
            expect(mockAdapter.read).toHaveBeenCalledTimes(1)
        })
    })
})

export {}
