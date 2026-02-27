jest.mock('obsidian', () => ({
    Notice: jest.fn(),
    TFile: jest.fn(),
}))
jest.mock('../src/settings', () => ({
    SettingsData: {
        enableOfflineMode: true,
        enableAutoSync: true,
        autoSyncIntervalMinutes: 30,
    },
}))

const mockGetIssue = jest.fn()
jest.mock('../src/client/jiraClient', () => ({
    __esModule: true,
    default: {
        getIssue: mockGetIssue,
    },
}))

const mockAdd = jest.fn()
jest.mock('../src/objectsCache', () => ({
    __esModule: true,
    default: {
        add: mockAdd,
    },
}))

const mockOfflineStore = {
    isEnabled: jest.fn(() => true),
    updateLastFullSync: jest.fn().mockResolvedValue(undefined),
}
jest.mock('../src/offlineStore', () => ({
    __esModule: true,
    default: mockOfflineStore,
}))

const mockVaultFiles = [
    { path: 'note1.md' },
    { path: 'note2.md' },
]
const mockCachedRead = jest.fn()
jest.mock('../src/main', () => ({
    __esModule: true,
    ObsidianApp: {
        vault: {
            getMarkdownFiles: () => mockVaultFiles,
            cachedRead: mockCachedRead,
        },
    },
}))

import SyncManager from '../src/syncManager'
import { SettingsData } from '../src/settings'

describe('SyncManager', () => {
    beforeEach(() => {
        jest.useFakeTimers()
        jest.clearAllMocks()
        mockGetIssue.mockReset()
        mockAdd.mockReset()
        mockCachedRead.mockReset()
        mockOfflineStore.isEnabled.mockReturnValue(true)
        SettingsData.enableOfflineMode = true
        SettingsData.enableAutoSync = true
        SettingsData.autoSyncIntervalMinutes = 30
        SyncManager.stop()
    })

    afterEach(() => {
        SyncManager.stop()
        jest.useRealTimers()
    })

    describe('start / stop', () => {
        test('start initializes timer without error', () => {
            expect(() => SyncManager.start()).not.toThrow()
        })

        test('stop clears timer without error', () => {
            SyncManager.start()
            expect(() => SyncManager.stop()).not.toThrow()
        })

        test('does not start timer when offline mode is disabled', () => {
            SettingsData.enableOfflineMode = false
            SyncManager.start()
            // Timer should not run; advance time and verify no sync
            jest.advanceTimersByTime(60_000)
            expect(mockCachedRead).not.toHaveBeenCalled()
        })

        test('does not start timer when auto-sync is disabled', () => {
            SettingsData.enableAutoSync = false
            SyncManager.start()
            jest.advanceTimersByTime(60_000)
            expect(mockCachedRead).not.toHaveBeenCalled()
        })
    })

    describe('isSyncing', () => {
        test('returns false initially', () => {
            expect(SyncManager.isSyncing()).toBe(false)
        })
    })

    describe('syncNow', () => {
        test('fetches all Jira keys from vault notes', async () => {
            mockCachedRead
                .mockResolvedValueOnce('Some text with PROJ-123 and PROJ-456 issues')
                .mockResolvedValueOnce('Another note with TEST-789')

            mockGetIssue
                .mockResolvedValueOnce({ key: 'PROJ-123', fields: {} })
                .mockResolvedValueOnce({ key: 'PROJ-456', fields: {} })
                .mockResolvedValueOnce({ key: 'TEST-789', fields: {} })

            await SyncManager.syncNow()

            expect(mockCachedRead).toHaveBeenCalledTimes(2)
            expect(mockGetIssue).toHaveBeenCalledTimes(3)
            expect(mockGetIssue).toHaveBeenCalledWith('PROJ-123')
            expect(mockGetIssue).toHaveBeenCalledWith('PROJ-456')
            expect(mockGetIssue).toHaveBeenCalledWith('TEST-789')
            expect(mockAdd).toHaveBeenCalledTimes(3)
            expect(mockOfflineStore.updateLastFullSync).toHaveBeenCalled()
        })

        test('handles fetch errors gracefully', async () => {
            mockCachedRead.mockResolvedValueOnce('PROJ-1 and PROJ-2')
                .mockResolvedValueOnce('')

            mockGetIssue
                .mockResolvedValueOnce({ key: 'PROJ-1', fields: {} })
                .mockRejectedValueOnce(new Error('Network error'))

            await SyncManager.syncNow()

            expect(mockGetIssue).toHaveBeenCalledTimes(2)
            // First succeeds, second fails
            expect(mockAdd).toHaveBeenCalledTimes(1)
            // updateLastFullSync should still be called
            expect(mockOfflineStore.updateLastFullSync).toHaveBeenCalled()
        })

        test('does nothing when no keys found', async () => {
            mockCachedRead
                .mockResolvedValueOnce('No jira keys here')
                .mockResolvedValueOnce('Also nothing')

            await SyncManager.syncNow()

            expect(mockGetIssue).not.toHaveBeenCalled()
        })

        test('does nothing when offline mode is disabled', async () => {
            mockOfflineStore.isEnabled.mockReturnValue(false)

            await SyncManager.syncNow()

            expect(mockCachedRead).not.toHaveBeenCalled()
            expect(mockGetIssue).not.toHaveBeenCalled()
        })

        test('deduplicates Jira keys across files', async () => {
            mockCachedRead
                .mockResolvedValueOnce('PROJ-1 and PROJ-2')
                .mockResolvedValueOnce('PROJ-1 and PROJ-3')

            mockGetIssue.mockResolvedValue({ key: 'X', fields: {} })

            await SyncManager.syncNow()

            // PROJ-1 should only be fetched once
            expect(mockGetIssue).toHaveBeenCalledTimes(3)
            const calledKeys = mockGetIssue.mock.calls.map((c: any[]) => c[0])
            expect(calledKeys.sort()).toEqual(['PROJ-1', 'PROJ-2', 'PROJ-3'])
        })
    })

    describe('restart', () => {
        test('restart does not throw', () => {
            SyncManager.start()
            expect(() => SyncManager.restart()).not.toThrow()
        })
    })
})

export {}
