import { App, Editor, MarkdownView, Notice, Plugin } from 'obsidian'
import { JiraIssueSettingTab } from './settings'
import JiraClient from './client/jiraClient'
import ObjectsCache from './objectsCache'
import OfflineStore from './offlineStore'
import { ColumnsSuggest } from './suggestions/columnsSuggest'
import { CountFenceRenderer } from './rendering/countFenceRenderer'
import { InlineIssueRenderer } from './rendering/inlineIssueRenderer'
import { IssueFenceRenderer } from './rendering/issueFenceRenderer'
import { SearchFenceRenderer } from './rendering/searchFenceRenderer'
import { SearchWizardModal } from './modals/searchWizardModal'
import { ViewPluginManager } from './rendering/inlineIssueViewPlugin'
import { QuerySuggest } from './suggestions/querySuggest'
import { setupIcons } from './icons/icons'
import API from './api/api'
import { JIRA_KEY_REGEX } from './interfaces/settingsInterfaces'
import SyncManager from './syncManager'

// TODO: text on mobile and implement horizontal scrolling

export let ObsidianApp: App = null

export default class JiraIssuePlugin extends Plugin {
    private _settingTab: JiraIssueSettingTab
    private _columnsSuggest: ColumnsSuggest
    private _querySuggest: QuerySuggest
    private _inlineIssueViewPlugin: ViewPluginManager
    public api = API

    async onload() {
        ObsidianApp = this.app
        this.registerAPI()
        this._settingTab = new JiraIssueSettingTab(this.app, this)
        await this._settingTab.loadSettings()
        this.addSettingTab(this._settingTab)
        JiraClient.updateCustomFieldsCache()
        // Load icons
        setupIcons()
        // Fence rendering
        this.registerMarkdownCodeBlockProcessor('jira-issue', IssueFenceRenderer)
        this.registerMarkdownCodeBlockProcessor('jira-search', SearchFenceRenderer)
        this.registerMarkdownCodeBlockProcessor('jira-count', CountFenceRenderer)
        // Suggestion menu for columns inside jira-search fence
        this.app.workspace.onLayoutReady(() => {
            this._columnsSuggest = new ColumnsSuggest(this.app)
            this.registerEditorSuggest(this._columnsSuggest)
        })
        // Suggestion menu for query inside jira-search fence
        this.app.workspace.onLayoutReady(() => {
            this._querySuggest = new QuerySuggest(this.app)
            this.registerEditorSuggest(this._querySuggest)
        })
        // Reading mode inline issue rendering
        this.registerMarkdownPostProcessor(InlineIssueRenderer)
        // Live preview inline issue rendering
        this._inlineIssueViewPlugin = new ViewPluginManager()
        this._inlineIssueViewPlugin.getViewPlugins().forEach(vp => this.registerEditorExtension(vp))

        // Settings refresh
        this._settingTab.onChange(() => {
            ObjectsCache.clear()
            JiraClient.updateCustomFieldsCache()
            this._inlineIssueViewPlugin.update()
            SyncManager.restart()
        })

        // Start auto-sync if enabled
        SyncManager.start()

        // Commands
        this.addCommand({
            id: 'obsidian-jira-issue-clear-cache',
            name: 'Clear cache',
            callback: () => {
                ObjectsCache.clear()
                JiraClient.updateCustomFieldsCache()
                new Notice('JiraIssue: Cache cleaned')
            }
        })
        this.addCommand({
            id: 'obsidian-jira-issue-template-fence',
            name: 'Insert issue template',
            editorCallback: (editor: Editor, view: MarkdownView) => {
                editor.replaceRange('```jira-issue\n\n```', editor.getCursor())
            }
        })
        this.addCommand({
            id: 'obsidian-jira-search-wizard-fence',
            name: 'Search wizard',
            editorCallback: (editor: Editor, view: MarkdownView) => {
                new SearchWizardModal(this.app, (result) => {
                    editor.replaceRange(result, editor.getCursor())
                }).open()
            }
        })
        this.addCommand({
            id: 'obsidian-jira-count-template-fence',
            name: 'Insert count template',
            editorCallback: (editor: Editor, view: MarkdownView) => {
                editor.replaceRange('```jira-count\n\n```', editor.getCursor())
            }
        })

        // Offline mode commands
        this.addCommand({
            id: 'obsidian-jira-issue-fetch-offline',
            name: 'Fetch & save current note issues offline',
            editorCallback: async (editor: Editor, view: MarkdownView) => {
                if (!OfflineStore.isEnabled()) {
                    new Notice('JiraIssue: Offline mode is disabled. Enable it in settings.')
                    return
                }
                const content = editor.getValue()
                const issueKeyRegex = new RegExp(JIRA_KEY_REGEX, 'g')
                const keys = new Set<string>()
                let match: RegExpExecArray
                while ((match = issueKeyRegex.exec(content)) !== null) {
                    keys.add(match[0])
                }
                if (keys.size === 0) {
                    new Notice('JiraIssue: No issue keys found in the current note.')
                    return
                }
                new Notice(`JiraIssue: Fetching ${keys.size} issue(s) for offline use...`)
                let saved = 0
                let errors = 0
                for (const key of keys) {
                    try {
                        const issue = await JiraClient.getIssue(key)
                        ObjectsCache.add(key, issue)
                        saved++
                    } catch (e) {
                        console.error(`JiraIssue: Error fetching ${key}:`, e)
                        errors++
                    }
                }
                await OfflineStore.updateLastFullSync()
                new Notice(`JiraIssue: Saved ${saved} issue(s) offline.${errors > 0 ? ` ${errors} error(s).` : ''}`)
            }
        })
        this.addCommand({
            id: 'obsidian-jira-issue-sync-all-vault',
            name: 'Sync all vault issues offline',
            callback: async () => {
                await SyncManager.syncNow()
            }
        })
        this.addCommand({
            id: 'obsidian-jira-issue-clear-offline-cache',
            name: 'Clear offline cache',
            callback: async () => {
                await OfflineStore.clear()
                new Notice('JiraIssue: Offline cache cleared.')
            }
        })
        this.addCommand({
            id: 'obsidian-jira-issue-offline-stats',
            name: 'Show offline cache stats',
            callback: async () => {
                const stats = await OfflineStore.getStats()
                new Notice(
                    `JiraIssue Offline Cache:\n` +
                    `Issues: ${stats.issueCount}\n` +
                    `Searches: ${stats.searchCount}\n` +
                    `Last sync: ${stats.lastFullSync || 'never'}`
                )
            }
        })
    }

    onunload() {
        SyncManager.stop()
        this._settingTab = null
        this._columnsSuggest = null
        this._inlineIssueViewPlugin = null
    }

    private registerAPI() {
        // @ts-ignore
        window.$ji = API
    }
}

