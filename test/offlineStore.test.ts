jest.mock('obsidian')
jest.mock('../src/settings', () => ({
    SettingsData: {
        enableOfflineMode: true,
        accounts: [
            { alias: 'myAlias', host: 'https://jira.example.com', cache: { statusColor: {} }, priority: 1, color: '#000' },
        ],
    },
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
        test('saves stripped issue and retrieves with restored account', async () => {
            const issueData = {
                key: 'PROJ-1',
                expand: 'schema',
                self: 'https://jira/rest/issue/123',
                account: { alias: 'myAlias', host: 'https://jira.example.com', password: 'secret', cache: { big: 'data' } },
                fields: { summary: 'Test', comment: { comments: [] as string[] }, worklog: { worklogs: [] as string[] } },
            }

            await OfflineStore.saveIssue('PROJ-1', issueData)

            expect(mockAdapter.write).toHaveBeenCalledTimes(1)
            const writtenData = JSON.parse(mockAdapter.write.mock.calls[0][1])
            const stored = writtenData.issues['PROJ-1']
            // Should be stripped
            expect(stored.data.expand).toBeUndefined()
            expect(stored.data.self).toBeUndefined()
            expect(stored.data.account).toEqual({ alias: 'myAlias', host: 'https://jira.example.com' })
            expect(stored.data.fields.comment).toBeUndefined()
            expect(stored.data.fields.worklog).toBeUndefined()
            expect(stored.data.fields.summary).toBe('Test')
            expect(stored.savedAt).toBe(kFakeDateNow.getTime())
            expect(stored.source).toBe('online')
            // version should be set
            expect(writtenData.version).toBe(2)

            // getIssue should restore full account from SettingsData
            const result = await OfflineStore.getIssue('PROJ-1')
            expect(result).not.toBeNull()
            expect(result.data.key).toBe('PROJ-1')
            expect(result.data.account.alias).toBe('myAlias')
            // Full account should be restored (has 'cache' from SettingsData)
            expect(result.data.account.cache).toBeDefined()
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

    describe('saveSearchResults / getSearchResults (normalized)', () => {
        test('normalizes search results: issues in shared pool, search stores keys', async () => {
            const searchData = {
                issues: [
                    { key: 'A-1', fields: { summary: 'First' }, account: { alias: 'myAlias', host: 'https://jira.example.com' } },
                    { key: 'A-2', fields: { summary: 'Second' }, account: { alias: 'myAlias', host: 'https://jira.example.com' } },
                ],
                total: 2,
                account: { alias: 'myAlias', host: 'https://jira.example.com', cache: { big: 'data' } },
            }

            await OfflineStore.saveSearchResults('project=A', searchData)

            expect(mockAdapter.write).toHaveBeenCalledTimes(1)
            const writtenData = JSON.parse(mockAdapter.write.mock.calls[0][1])

            // Search result should store only keys
            const sr = writtenData.searchResults['project=A']
            expect(sr.data.issueKeys).toEqual(['A-1', 'A-2'])
            expect(sr.data.total).toBe(2)
            expect(sr.data.issues).toBeUndefined()
            expect(sr.data.account).toEqual({ alias: 'myAlias', host: 'https://jira.example.com' })

            // Issues should be in the shared pool
            expect(writtenData.issues['A-1']).toBeDefined()
            expect(writtenData.issues['A-2']).toBeDefined()
            expect(writtenData.issues['A-1'].data.fields.summary).toBe('First')
        })

        test('reassembles search results on read', async () => {
            const searchData = {
                issues: [
                    { key: 'B-1', fields: { summary: 'Hello' }, account: { alias: 'myAlias', host: 'https://jira.example.com' } },
                ],
                total: 1,
                account: { alias: 'myAlias', host: 'https://jira.example.com' },
            }

            await OfflineStore.saveSearchResults('project=B', searchData)

            const result = await OfflineStore.getSearchResults('project=B')
            expect(result).not.toBeNull()
            expect(result.data.issues).toHaveLength(1)
            expect(result.data.issues[0].key).toBe('B-1')
            expect(result.data.issues[0].fields.summary).toBe('Hello')
            expect(result.data.total).toBe(1)
            // Account should be restored
            expect(result.data.account.alias).toBe('myAlias')
            expect(result.data.account.cache).toBeDefined()
        })

        test('deduplicates issues across searches', async () => {
            await OfflineStore.saveSearchResults('q1', {
                issues: [{ key: 'X-1', fields: { summary: 'v1' }, account: { alias: 'myAlias', host: 'h' } }],
                total: 1,
                account: { alias: 'myAlias', host: 'h' },
            })
            // Advance time so second save is "newer"
            jest.setSystemTime(new Date(kFakeDateNow.getTime() + 60000))
            await OfflineStore.saveSearchResults('q2', {
                issues: [{ key: 'X-1', fields: { summary: 'v2' }, account: { alias: 'myAlias', host: 'h' } }],
                total: 1,
                account: { alias: 'myAlias', host: 'h' },
            })

            const lastWrite = mockAdapter.write.mock.calls[mockAdapter.write.mock.calls.length - 1][1]
            const writtenData = JSON.parse(lastWrite)
            // Only one copy in the shared pool, with the newer data
            expect(Object.keys(writtenData.issues)).toContain('X-1')
            expect(writtenData.issues['X-1'].data.fields.summary).toBe('v2')
        })

        test('returns null for non-existent key', async () => {
            const result = await OfflineStore.getSearchResults('nonexistent query')
            expect(result).toBeNull()
        })
    })

    describe('compact JSON', () => {
        test('writes JSON without indentation', async () => {
            await OfflineStore.saveIssue('PROJ-1', { key: 'PROJ-1', fields: { summary: 'Test' } })

            const writtenJson = mockAdapter.write.mock.calls[0][1]
            // Compact JSON should not contain newlines
            expect(writtenJson).not.toContain('\n')
        })
    })

    describe('clear', () => {
        test('clears all data', async () => {
            await OfflineStore.saveIssue('PROJ-1', { key: 'PROJ-1' })
            await OfflineStore.clear()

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
        test('reads existing v2 store from disk', async () => {
            OfflineStore.invalidateMemoryCache()
            const existingStore = {
                version: 2,
                issues: {
                    'EXIST-1': { data: { key: 'EXIST-1', account: { alias: 'myAlias', host: 'https://jira.example.com' } }, savedAt: 1000, source: 'online' },
                },
                searchResults: {},
                lastFullSync: null as string | null,
            }
            mockAdapter.exists.mockResolvedValue(true)
            mockAdapter.read.mockResolvedValue(JSON.stringify(existingStore))

            const result = await OfflineStore.getIssue('EXIST-1')
            expect(result).not.toBeNull()
            expect(result.data.key).toBe('EXIST-1')
            expect(mockAdapter.read).toHaveBeenCalledTimes(1)
        })

        test('migrates v1 store to v2 on read', async () => {
            OfflineStore.invalidateMemoryCache()
            const v1Store = {
                issues: {
                    'OLD-1': { data: { key: 'OLD-1', fields: { summary: 'Old' }, account: { alias: 'myAlias', host: 'h', cache: { big: 'data' } } }, savedAt: 500, source: 'online' },
                },
                searchResults: {
                    'query1': {
                        data: {
                            issues: [
                                { key: 'S-1', fields: { summary: 'SearchIssue' }, account: { alias: 'myAlias', host: 'h', cache: { big: 'data' } } },
                            ],
                            total: 1,
                            account: { alias: 'myAlias', host: 'h', cache: { big: 'data' } },
                        },
                        savedAt: 1000,
                        source: 'online',
                    },
                },
                lastFullSync: 999,
            }
            mockAdapter.exists.mockResolvedValue(true)
            mockAdapter.read.mockResolvedValue(JSON.stringify(v1Store))

            // Trigger read
            const issue = await OfflineStore.getIssue('OLD-1')
            expect(issue).not.toBeNull()

            // Should have written migrated v2 store
            expect(mockAdapter.write).toHaveBeenCalledTimes(1)
            const migrated = JSON.parse(mockAdapter.write.mock.calls[0][1])
            expect(migrated.version).toBe(2)
            // S-1 should be in shared issue pool (extracted from search)
            expect(migrated.issues['S-1']).toBeDefined()
            expect(migrated.issues['S-1'].data.account).toEqual({ alias: 'myAlias', host: 'h' })
            expect(migrated.issues['S-1'].data.fields.summary).toBe('SearchIssue')
            // account.cache should be stripped
            expect(migrated.issues['S-1'].data.account.cache).toBeUndefined()
            // searchResults should have issueKeys instead of full issues
            expect(migrated.searchResults['query1'].data.issueKeys).toEqual(['S-1'])
            expect(migrated.searchResults['query1'].data.issues).toBeUndefined()
        })
    })
})

export {}
