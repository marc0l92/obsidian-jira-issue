import { Notice, TFile } from 'obsidian'
import { ObsidianApp } from './main'
import { SettingsData } from './settings'
import { JIRA_KEY_REGEX } from './interfaces/settingsInterfaces'
import JiraClient from './client/jiraClient'
import ObjectsCache from './objectsCache'
import OfflineStore from './offlineStore'

const JIRA_FENCE_REGEX = /```jira-(?:issue|search|count)\s*\n([\s\S]*?)```/g

let syncTimerId: ReturnType<typeof setInterval> | null = null
let isSyncing = false

/**
 * Collects all unique Jira issue keys from all markdown files in the vault.
 */
async function collectAllJiraKeys(): Promise<Set<string>> {
    const keys = new Set<string>()
    const keyRegex = new RegExp(JIRA_KEY_REGEX, 'g')
    const files = ObsidianApp.vault.getMarkdownFiles()

    for (const file of files) {
        try {
            const content = await ObsidianApp.vault.cachedRead(file)
            let match: RegExpExecArray
            // Scan for keys inside jira-issue fences
            while ((match = keyRegex.exec(content)) !== null) {
                keys.add(match[0])
            }
        } catch (e) {
            // File might be unavailable, skip
        }
    }
    return keys
}

/**
 * Runs a full sync cycle: scans vault for Jira keys and fetches fresh data.
 */
async function runSync(silent = true): Promise<void> {
    if (isSyncing) {
        if (!silent) new Notice('JiraIssue: Sync is already in progress…')
        return
    }
    if (!OfflineStore.isEnabled()) return

    isSyncing = true
    try {
        const keys = await collectAllJiraKeys()
        if (keys.size === 0) {
            if (!silent) new Notice('JiraIssue: No Jira issue keys found in vault.')
            isSyncing = false
            return
        }

        if (!silent) new Notice(`JiraIssue: Auto-sync started — ${keys.size} issue(s)…`)

        let saved = 0
        let errors = 0
        for (const key of keys) {
            try {
                const issue = await JiraClient.getIssue(key)
                ObjectsCache.add(key, issue)
                saved++
            } catch (e) {
                console.warn(`JiraIssue:AutoSync: Error fetching ${key}`, e)
                errors++
            }
        }

        await OfflineStore.updateLastFullSync()

        if (!silent) {
            new Notice(
                `JiraIssue: Auto-sync done — ${saved} saved` +
                (errors > 0 ? `, ${errors} error(s)` : '')
            )
        }
        console.log(`JiraIssue:AutoSync: Completed. ${saved} saved, ${errors} errors.`)
    } catch (e) {
        console.error('JiraIssue:AutoSync: Unexpected error', e)
    } finally {
        isSyncing = false
    }
}

/**
 * Starts the periodic auto-sync timer based on current settings.
 */
function startTimer(): void {
    stopTimer()
    if (!SettingsData.enableOfflineMode || !SettingsData.enableAutoSync) return

    const intervalMs = Math.max(1, SettingsData.autoSyncIntervalMinutes) * 60 * 1000
    console.log(`JiraIssue:AutoSync: Timer started — every ${SettingsData.autoSyncIntervalMinutes} min`)

    // Run first sync after a short delay to let Obsidian fully load
    setTimeout(() => {
        if (SettingsData.enableAutoSync && SettingsData.enableOfflineMode) {
            runSync(true)
        }
    }, 15_000)

    syncTimerId = setInterval(() => {
        runSync(true)
    }, intervalMs)
}

/**
 * Stops the periodic auto-sync timer.
 */
function stopTimer(): void {
    if (syncTimerId !== null) {
        clearInterval(syncTimerId)
        syncTimerId = null
        console.log('JiraIssue:AutoSync: Timer stopped')
    }
}

const SyncManager = {
    /**
     * Initialize auto-sync (call from plugin onload).
     */
    start(): void {
        startTimer()
    },

    /**
     * Stop auto-sync (call from plugin onunload).
     */
    stop(): void {
        stopTimer()
    },

    /**
     * Restart the timer — call when settings change.
     */
    restart(): void {
        startTimer()
    },

    /**
     * Run a sync immediately (used for the manual command).
     */
    async syncNow(): Promise<void> {
        await runSync(false)
    },

    /**
     * Returns whether a sync is in progress.
     */
    isSyncing(): boolean {
        return isSyncing
    },
}

export default SyncManager
