jest.mock('../src/settings', () => { return { SettingsData: { cacheTime: '15m' } } })

const mockOfflineStore = {
    isEnabled: jest.fn(() => false),
    saveIssue: jest.fn().mockResolvedValue(undefined),
    saveSearchResults: jest.fn().mockResolvedValue(undefined),
    getIssue: jest.fn().mockResolvedValue(null),
    getSearchResults: jest.fn().mockResolvedValue(null),
}
jest.mock('../src/offlineStore', () => ({
    __esModule: true,
    default: mockOfflineStore,
}))

import ObjectsCache from '../src/objectsCache'

const kKey1 = 'key1'
const kKey2 = 'key2'
const kVal1 = 'val1'
const kVal2 = 'val2'
const kFakeDateNow = new Date(Date.UTC(2000, 0, 1))
const kFakeDateAfterExpiration = new Date(Date.UTC(2000, 0, 2))

describe('ObjectsCache', () => {
    beforeEach(() => {
        jest.useFakeTimers().setSystemTime(kFakeDateNow)
        ObjectsCache.clear()
        jest.clearAllMocks()
        mockOfflineStore.isEnabled.mockReturnValue(false)
    })

    test('Item add, get, delete', () => {
        expect(ObjectsCache.get(kKey1)).toBeNull()
        expect(ObjectsCache.get(kKey2)).toBeNull()

        ObjectsCache.add(kKey1, kVal1)

        expect(ObjectsCache.get(kKey1).data).toEqual(kVal1)
        expect(ObjectsCache.get(kKey2)).toBeNull()

        ObjectsCache.delete(kKey1)
        ObjectsCache.delete(kKey2)

        expect(ObjectsCache.get(kKey1)).toBeNull()
        expect(ObjectsCache.get(kKey2)).toBeNull()
    })

    test('Cache clear', () => {
        ObjectsCache.add(kKey1, kVal1)
        ObjectsCache.add(kKey2, kVal2)

        expect(ObjectsCache.get(kKey1).data).toEqual(kVal1)
        expect(ObjectsCache.get(kKey2).data).toEqual(kVal2)

        ObjectsCache.clear()

        expect(ObjectsCache.get(kKey1)).toBeNull()
        expect(ObjectsCache.get(kKey2)).toBeNull()
    })

    test('Item updateTime', () => {
        const cacheItem = {
            data: kVal1,
            isError: false,
            isOffline: false,
            updateTime: kFakeDateNow.getTime(),
        }
        expect(ObjectsCache.add(kKey1, kVal1)).toEqual(cacheItem)
        expect(ObjectsCache.get(kKey1)).toEqual(cacheItem)
    })

    test('Item error', () => {
        const cacheItem = {
            data: kVal1,
            isError: true,
            isOffline: false,
            updateTime: kFakeDateNow.getTime(),
        }
        expect(ObjectsCache.add(kKey1, kVal1, true)).toEqual(cacheItem)
        expect(ObjectsCache.get(kKey1)).toEqual(cacheItem)
    })

    test('Item getTime', () => {
        expect(ObjectsCache.getTime(kKey1)).toBeNull()
        ObjectsCache.add(kKey1, kVal1)
        expect(ObjectsCache.getTime(kKey1)).toEqual('Sat, Jan 1, 2000 12:00 AM')
    })

    test('Item get item after expiration', () => {
        expect(ObjectsCache.get(kKey1)).toBeNull()
        ObjectsCache.add(kKey1, kVal1)
        expect(ObjectsCache.get(kKey1)).not.toBeNull()
        jest.useFakeTimers().setSystemTime(kFakeDateAfterExpiration)
        expect(ObjectsCache.get(kKey1)).toBeNull()
    })

    describe('addSearchResults', () => {
        test('adds search results to cache', () => {
            const result = ObjectsCache.addSearchResults(kKey1, kVal1)
            expect(result.data).toEqual(kVal1)
            expect(result.isError).toBe(false)
            expect(result.isOffline).toBe(false)
            expect(ObjectsCache.get(kKey1).data).toEqual(kVal1)
        })

        test('persists to offline store when enabled', () => {
            mockOfflineStore.isEnabled.mockReturnValue(true)
            ObjectsCache.addSearchResults(kKey1, kVal1)
            expect(mockOfflineStore.saveSearchResults).toHaveBeenCalledWith(kKey1, kVal1)
        })

        test('does not persist to offline store when disabled', () => {
            mockOfflineStore.isEnabled.mockReturnValue(false)
            ObjectsCache.addSearchResults(kKey1, kVal1)
            expect(mockOfflineStore.saveSearchResults).not.toHaveBeenCalled()
        })
    })

    describe('add with offline store', () => {
        test('persists to offline store when enabled', () => {
            mockOfflineStore.isEnabled.mockReturnValue(true)
            ObjectsCache.add(kKey1, kVal1)
            expect(mockOfflineStore.saveIssue).toHaveBeenCalledWith(kKey1, kVal1)
        })

        test('does not persist errors to offline store', () => {
            mockOfflineStore.isEnabled.mockReturnValue(true)
            ObjectsCache.add(kKey1, kVal1, true)
            expect(mockOfflineStore.saveIssue).not.toHaveBeenCalled()
        })
    })

    describe('getWithOfflineFallback', () => {
        test('returns RAM cache item when available', async () => {
            ObjectsCache.add(kKey1, kVal1)
            const result = await ObjectsCache.getWithOfflineFallback(kKey1)
            expect(result).not.toBeNull()
            expect(result.data).toEqual(kVal1)
            expect(result.isOffline).toBe(false)
        })

        test('falls back to offline store when RAM miss', async () => {
            mockOfflineStore.isEnabled.mockReturnValue(true)
            mockOfflineStore.getIssue.mockResolvedValueOnce({
                data: kVal1,
                savedAt: kFakeDateNow.getTime(),
                source: 'online',
            })

            const result = await ObjectsCache.getWithOfflineFallback(kKey1)
            expect(result).not.toBeNull()
            expect(result.data).toEqual(kVal1)
            expect(result.isOffline).toBe(true)
            expect(mockOfflineStore.getIssue).toHaveBeenCalledWith(kKey1)
        })

        test('returns null when both RAM and offline miss', async () => {
            mockOfflineStore.isEnabled.mockReturnValue(true)
            mockOfflineStore.getIssue.mockResolvedValueOnce(null)

            const result = await ObjectsCache.getWithOfflineFallback(kKey1)
            expect(result).toBeNull()
        })

        test('returns null when offline store is disabled and RAM miss', async () => {
            mockOfflineStore.isEnabled.mockReturnValue(false)

            const result = await ObjectsCache.getWithOfflineFallback(kKey1)
            expect(result).toBeNull()
            expect(mockOfflineStore.getIssue).not.toHaveBeenCalled()
        })
    })

    describe('getSearchWithOfflineFallback', () => {
        test('returns RAM cache item when available', async () => {
            ObjectsCache.addSearchResults(kKey1, kVal1)
            const result = await ObjectsCache.getSearchWithOfflineFallback(kKey1)
            expect(result).not.toBeNull()
            expect(result.data).toEqual(kVal1)
        })

        test('falls back to offline store on RAM miss', async () => {
            mockOfflineStore.isEnabled.mockReturnValue(true)
            mockOfflineStore.getSearchResults.mockResolvedValueOnce({
                data: kVal1,
                savedAt: kFakeDateNow.getTime(),
                source: 'online',
            })

            const result = await ObjectsCache.getSearchWithOfflineFallback(kKey1)
            expect(result).not.toBeNull()
            expect(result.data).toEqual(kVal1)
            expect(result.isOffline).toBe(true)
        })

        test('returns null when both miss', async () => {
            mockOfflineStore.isEnabled.mockReturnValue(true)
            mockOfflineStore.getSearchResults.mockResolvedValueOnce(null)

            const result = await ObjectsCache.getSearchWithOfflineFallback(kKey1)
            expect(result).toBeNull()
        })
    })

    describe('isOffline', () => {
        test('returns false for non-offline item', () => {
            ObjectsCache.add(kKey1, kVal1)
            expect(ObjectsCache.isOffline(kKey1)).toBe(false)
        })

        test('returns false for non-existent key', () => {
            expect(ObjectsCache.isOffline('nonexistent')).toBe(false)
        })

        test('returns true after offline fallback populates cache', async () => {
            mockOfflineStore.isEnabled.mockReturnValue(true)
            mockOfflineStore.getIssue.mockResolvedValueOnce({
                data: kVal1,
                savedAt: kFakeDateNow.getTime(),
                source: 'online',
            })
            await ObjectsCache.getWithOfflineFallback(kKey1)
            expect(ObjectsCache.isOffline(kKey1)).toBe(true)
        })
    })
})

export { }