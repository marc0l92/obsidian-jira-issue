import { IOfflineCacheEntry, IOfflineStore } from "./interfaces/settingsInterfaces"
import { ObsidianApp } from "./main"
import { SettingsData } from "./settings"

const moment = require('moment')

const OFFLINE_STORE_FILENAME = '.jira-offline-cache.json'

function getEmptyStore(): IOfflineStore {
    return {
        issues: {},
        searchResults: {},
        lastFullSync: null,
    }
}

let storeCache: IOfflineStore | null = null

async function readStore(): Promise<IOfflineStore> {
    if (storeCache) {
        return storeCache
    }
    try {
        const adapter = ObsidianApp.vault.adapter
        const path = `${ObsidianApp.vault.configDir}/${OFFLINE_STORE_FILENAME}`
        if (await adapter.exists(path)) {
            const raw = await adapter.read(path)
            storeCache = JSON.parse(raw) as IOfflineStore
            return storeCache
        }
    } catch (e) {
        console.error('JiraIssue:OfflineStore: Error reading offline store', e)
    }
    storeCache = getEmptyStore()
    return storeCache
}

async function writeStore(store: IOfflineStore): Promise<void> {
    try {
        const adapter = ObsidianApp.vault.adapter
        const path = `${ObsidianApp.vault.configDir}/${OFFLINE_STORE_FILENAME}`
        storeCache = store
        await adapter.write(path, JSON.stringify(store, null, 2))
    } catch (e) {
        console.error('JiraIssue:OfflineStore: Error writing offline store', e)
    }
}

const OfflineStore = {

    isEnabled(): boolean {
        return SettingsData.enableOfflineMode
    },

    async saveIssue(key: string, data: any): Promise<void> {
        if (!this.isEnabled()) return
        const store = await readStore()
        store.issues[key] = {
            data: data,
            savedAt: Date.now(),
            source: 'online',
        }
        await writeStore(store)
    },

    async getIssue(key: string): Promise<IOfflineCacheEntry<any> | null> {
        if (!this.isEnabled()) return null
        const store = await readStore()
        return store.issues[key] || null
    },

    async saveSearchResults(cacheKey: string, data: any): Promise<void> {
        if (!this.isEnabled()) return
        const store = await readStore()
        store.searchResults[cacheKey] = {
            data: data,
            savedAt: Date.now(),
            source: 'online',
        }
        await writeStore(store)
    },

    async getSearchResults(cacheKey: string): Promise<IOfflineCacheEntry<any> | null> {
        if (!this.isEnabled()) return null
        const store = await readStore()
        return store.searchResults[cacheKey] || null
    },

    getTimeFormatted(timestamp: number): string {
        return moment(timestamp).format('llll')
    },

    async getLastSyncTime(): Promise<string | null> {
        const store = await readStore()
        if (store.lastFullSync) {
            return moment(store.lastFullSync).format('llll')
        }
        return null
    },

    async updateLastFullSync(): Promise<void> {
        const store = await readStore()
        store.lastFullSync = Date.now()
        await writeStore(store)
    },

    async clear(): Promise<void> {
        storeCache = null
        const store = getEmptyStore()
        await writeStore(store)
    },

    async getStats(): Promise<{ issueCount: number, searchCount: number, lastFullSync: string | null }> {
        const store = await readStore()
        return {
            issueCount: Object.keys(store.issues).length,
            searchCount: Object.keys(store.searchResults).length,
            lastFullSync: store.lastFullSync ? moment(store.lastFullSync).format('llll') : null,
        }
    },

    invalidateMemoryCache(): void {
        storeCache = null
    },
}

export default OfflineStore
