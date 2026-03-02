import { IOfflineCacheEntry, IOfflineSearchEntry, IOfflineStore } from "./interfaces/settingsInterfaces"
import { ObsidianApp } from "./main"
import { SettingsData } from "./settings"

const moment = require('moment')

const OFFLINE_STORE_FILENAME = '.jira-offline-cache.json'
const STORE_VERSION = 2

/**
 * Fields stripped from issues when saving to offline cache.
 * These are large, not used for rendering, or reconstructable.
 */
const STRIP_FIELDS = ['comment', 'worklog', 'watches', 'votes', 'subtasks', 'issuelinks', 'attachment']

function getEmptyStore(): IOfflineStore {
    return {
        version: STORE_VERSION,
        issues: {},
        searchResults: {},
        lastFullSync: null,
    }
}

/**
 * Strip an issue object for compact cache storage:
 * - account → {alias, host} (reconstructed on read from SettingsData)
 * - remove heavy non-renderable fields
 * - remove expand, self
 */
function stripIssueForCache(issue: any): any {
    const stripped = { ...issue }
    // Minimize account — keep only alias/host for reconstruction
    if (stripped.account) {
        stripped.account = {
            alias: stripped.account.alias || '',
            host: stripped.account.host || '',
        }
    }
    // Remove heavy non-renderable fields
    if (stripped.fields) {
        stripped.fields = { ...stripped.fields }
        for (const f of STRIP_FIELDS) {
            delete stripped.fields[f]
        }
    }
    // Remove Jira metadata
    delete stripped.expand
    delete stripped.self
    return stripped
}

/**
 * Restore the full account object on an issue from SettingsData.
 * Matches by alias first, then by host.
 */
function restoreAccount(issue: any): any {
    if (!issue || !issue.account) return issue
    const stub = issue.account
    const accounts = SettingsData?.accounts || []
    const match = accounts.find((a: any) => a.alias === stub.alias)
        || accounts.find((a: any) => a.host === stub.host)
    if (match) {
        issue.account = match
    }
    return issue
}

/**
 * Migrate v1 store (issues embedded in searchResults) to v2 (normalized).
 */
function migrateV1toV2(store: any): IOfflineStore {
    const newStore = getEmptyStore()
    // Copy issues, stripping them
    if (store.issues) {
        for (const [key, entry] of Object.entries(store.issues) as [string, any][]) {
            newStore.issues[key] = {
                data: stripIssueForCache(entry.data),
                savedAt: entry.savedAt,
                source: entry.source,
            }
        }
    }
    // Normalize search results
    if (store.searchResults) {
        for (const [query, entry] of Object.entries(store.searchResults) as [string, any][]) {
            const data = entry.data || {}
            const issues: any[] = data.issues || []
            const issueKeys: string[] = []
            for (const iss of issues) {
                const k = iss.key || '?'
                issueKeys.push(k)
                // Store in shared pool (keep newest)
                if (!newStore.issues[k] || entry.savedAt > newStore.issues[k].savedAt) {
                    newStore.issues[k] = {
                        data: stripIssueForCache(iss),
                        savedAt: entry.savedAt,
                        source: entry.source,
                    }
                }
            }
            const accountStub = data.account
                ? { alias: data.account.alias || '', host: data.account.host || '' }
                : undefined
            newStore.searchResults[query] = {
                data: {
                    issueKeys,
                    total: data.total || issues.length,
                    isLast: data.isLast,
                    account: accountStub,
                },
                savedAt: entry.savedAt,
                source: entry.source,
            }
        }
    }
    newStore.lastFullSync = store.lastFullSync || null
    return newStore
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
            let parsed = JSON.parse(raw)
            // Migrate old format
            if (!parsed.version || parsed.version < STORE_VERSION) {
                console.log('JiraIssue:OfflineStore: Migrating cache v1 → v2')
                parsed = migrateV1toV2(parsed)
                // Rewrite in new format
                storeCache = parsed
                await writeStore(parsed)
                return storeCache
            }
            storeCache = parsed as IOfflineStore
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
        await adapter.write(path, JSON.stringify(store))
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
            data: stripIssueForCache(data),
            savedAt: Date.now(),
            source: 'online',
        }
        await writeStore(store)
    },

    async getIssue(key: string): Promise<IOfflineCacheEntry<any> | null> {
        if (!this.isEnabled()) return null
        const store = await readStore()
        const entry = store.issues[key]
        if (!entry) return null
        // Restore full account before returning
        const restored = { ...entry, data: restoreAccount({ ...entry.data }) }
        return restored
    },

    async saveSearchResults(cacheKey: string, data: any): Promise<void> {
        if (!this.isEnabled()) return
        const store = await readStore()
        const issues: any[] = data.issues || []
        const issueKeys: string[] = []
        // Normalize: store each issue in the shared pool
        for (const iss of issues) {
            const k = iss.key || '?'
            issueKeys.push(k)
            store.issues[k] = {
                data: stripIssueForCache(iss),
                savedAt: Date.now(),
                source: 'online',
            }
        }
        // Store search result with just keys and metadata
        const accountStub = data.account
            ? { alias: data.account.alias || '', host: data.account.host || '' }
            : undefined
        store.searchResults[cacheKey] = {
            data: {
                issueKeys,
                total: data.total || issues.length,
                isLast: data.isLast,
                account: accountStub,
            },
            savedAt: Date.now(),
            source: 'online',
        }
        await writeStore(store)
    },

    async getSearchResults(cacheKey: string): Promise<IOfflineCacheEntry<any> | null> {
        if (!this.isEnabled()) return null
        const store = await readStore()
        const entry = store.searchResults[cacheKey]
        if (!entry) return null
        // Reassemble: look up each issue from the shared pool
        const issues: any[] = []
        for (const key of entry.data.issueKeys) {
            const issueEntry = store.issues[key]
            if (issueEntry) {
                issues.push(restoreAccount({ ...issueEntry.data }))
            }
        }
        // Restore account on search result
        let account = entry.data.account
        if (account) {
            const accounts = SettingsData?.accounts || []
            account = accounts.find((a: any) => a.alias === account.alias)
                || accounts.find((a: any) => a.host === account.host)
                || account
        }
        return {
            data: {
                issues,
                total: entry.data.total,
                isLast: entry.data.isLast,
                account,
            },
            savedAt: entry.savedAt,
            source: entry.source,
        }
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
