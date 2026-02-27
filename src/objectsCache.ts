import { SettingsData } from "./settings"
import OfflineStore from "./offlineStore"

const ms = require('ms')
const moment = require('moment')

interface CacheItem {
    updateTime: number,
    data: unknown,
    isError: boolean,
    isOffline?: boolean,
}
interface Cache {
    [key: string]: CacheItem
}

let cache: Cache = {}

export default {

    add<T>(key: string, object: T, isError = false): CacheItem {
        cache[key] = {
            updateTime: Date.now(),
            data: object,
            isError: isError,
            isOffline: false,
        }
        // Persist to offline store (async, fire-and-forget)
        if (!isError && OfflineStore.isEnabled()) {
            OfflineStore.saveIssue(key, object).catch(e => {
                console.error('JiraIssue:OfflineStore: Error saving to offline store', e)
            })
        }
        return cache[key]
    },

    addSearchResults<T>(key: string, object: T, isError = false): CacheItem {
        cache[key] = {
            updateTime: Date.now(),
            data: object,
            isError: isError,
            isOffline: false,
        }
        // Persist to offline store (async, fire-and-forget)
        if (!isError && OfflineStore.isEnabled()) {
            OfflineStore.saveSearchResults(key, object).catch(e => {
                console.error('JiraIssue:OfflineStore: Error saving search results to offline store', e)
            })
        }
        return cache[key]
    },

    get(key: string): CacheItem {
        if (key in cache && cache[key].updateTime + ms(SettingsData.cacheTime) > Date.now()) {
            return cache[key]
        }
        return null
    },

    /**
     * Try to get from RAM cache first, then fall back to offline store.
     * Returns a CacheItem with isOffline=true if data came from offline store.
     */
    async getWithOfflineFallback(key: string): Promise<CacheItem | null> {
        // Check RAM cache first
        const ramItem = this.get(key)
        if (ramItem) {
            return ramItem
        }
        // Fall back to offline store
        if (OfflineStore.isEnabled()) {
            const offlineEntry = await OfflineStore.getIssue(key)
            if (offlineEntry) {
                const item: CacheItem = {
                    updateTime: offlineEntry.savedAt,
                    data: offlineEntry.data,
                    isError: false,
                    isOffline: true,
                }
                // Place into RAM cache so subsequent reads are fast
                cache[key] = item
                return item
            }
        }
        return null
    },

    /**
     * Try to get search results from RAM cache first, then fall back to offline store.
     */
    async getSearchWithOfflineFallback(key: string): Promise<CacheItem | null> {
        const ramItem = this.get(key)
        if (ramItem) {
            return ramItem
        }
        if (OfflineStore.isEnabled()) {
            const offlineEntry = await OfflineStore.getSearchResults(key)
            if (offlineEntry) {
                const item: CacheItem = {
                    updateTime: offlineEntry.savedAt,
                    data: offlineEntry.data,
                    isError: false,
                    isOffline: true,
                }
                cache[key] = item
                return item
            }
        }
        return null
    },

    getTime(key: string): string {
        if (key in cache) {
            return moment(cache[key].updateTime).format('llll')
        }
        return null
    },

    isOffline(key: string): boolean {
        if (key in cache) {
            return cache[key].isOffline || false
        }
        return false
    },

    delete(key: string): void {
        if (key in cache) {
            delete cache[key]
        }
    },

    clear(): void {
        cache = {}
    },
}
