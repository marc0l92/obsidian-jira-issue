import { App, Editor, MarkdownView, Notice, Plugin, Modal, Setting } from 'obsidian'
import { JiraIssueSettingTab } from './settings'
import JiraClient from './client/jiraClient'
import ObjectsCache from './objectsCache'
import OfflineStore from './offlineStore'
import { ColumnsSuggest } from './suggestions/columnsSuggest'
import { CountFenceRenderer } from './rendering/countFenceRenderer'
import { InlineIssueRenderer } from './rendering/inlineIssueRenderer'
import { IssueFenceRenderer } from './rendering/issueFenceRenderer'
import { SearchFenceRenderer } from './rendering/searchFenceRenderer'
import { SnapshotFenceRenderer } from './rendering/snapshotFenceRenderer'
import { SearchWizardModal } from './modals/searchWizardModal'
import { ViewPluginManager } from './rendering/inlineIssueViewPlugin'
import { QuerySuggest } from './suggestions/querySuggest'
import { setupIcons } from './icons/icons'
import API from './api/api'
import { JIRA_KEY_REGEX } from './interfaces/settingsInterfaces'
import SyncManager from './syncManager'
import { buildIssueSnapshotBlock, buildSearchSnapshotBlock, buildCountSnapshotBlock, refreshSnapshotAtCursor, SNAPSHOT_FIELDS, getDefaultSnapshotFields, getSearchResultsLimit } from './snapshotUtils'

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
        this.registerMarkdownCodeBlockProcessor('jira-snapshot', SnapshotFenceRenderer)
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

        // Snapshot commands
        this.addCommand({
            id: 'obsidian-jira-snapshot-issue',
            name: 'Snapshot issue (static)',
            editorCallback: async (editor: Editor, view: MarkdownView) => {
                new SnapshotIssueModal(this.app, async (issueKey: string, fields: string[]) => {
                    try {
                        new Notice(`JiraIssue: Fetching ${issueKey}…`)
                        const issue = await JiraClient.getIssue(issueKey)
                        const block = buildIssueSnapshotBlock(issueKey, issue, fields)
                        editor.replaceRange(block + '\n', editor.getCursor())
                        new Notice('JiraIssue: Snapshot inserted ✅')
                    } catch (e) {
                        new Notice(`JiraIssue: Error fetching issue: ${e}`)
                    }
                }).open()
            }
        })
        this.addCommand({
            id: 'obsidian-jira-snapshot-search',
            name: 'Snapshot search (static)',
            editorCallback: async (editor: Editor, view: MarkdownView) => {
                new SnapshotSearchModal(this.app, async (query: string, fields: string[]) => {
                    try {
                        new Notice(`JiraIssue: Running search…`)
                        const results = await JiraClient.getSearchResults(query, { limit: getSearchResultsLimit() })
                        const block = buildSearchSnapshotBlock(query, results, undefined, fields)
                        editor.replaceRange(block + '\n', editor.getCursor())
                        new Notice(`JiraIssue: Search snapshot inserted (${results.issues.length} issues) ✅`)
                    } catch (e) {
                        new Notice(`JiraIssue: Error running search: ${e}`)
                    }
                }).open()
            }
        })
        this.addCommand({
            id: 'obsidian-jira-snapshot-count',
            name: 'Snapshot count (static)',
            editorCallback: async (editor: Editor, view: MarkdownView) => {
                new SnapshotSearchModal(this.app, async (query: string) => {
                    try {
                        new Notice(`JiraIssue: Running count…`)
                        const results = await JiraClient.getSearchResults(query, { limit: 1 })
                        const block = buildCountSnapshotBlock(query, results.total)
                        editor.replaceRange(block + '\n', editor.getCursor())
                        new Notice(`JiraIssue: Count snapshot inserted (${results.total}) ✅`)
                    } catch (e) {
                        new Notice(`JiraIssue: Error running count: ${e}`)
                    }
                }).open()
            }
        })
        this.addCommand({
            id: 'obsidian-jira-snapshot-refresh',
            name: 'Refresh snapshot at cursor',
            editorCallback: async (editor: Editor, view: MarkdownView) => {
                await refreshSnapshotAtCursor(editor)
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

/**
 * Modal to input a Jira issue key and select fields for snapshot.
 */
class SnapshotIssueModal extends Modal {
    private _onSubmit: (issueKey: string, fields: string[]) => void

    constructor(app: App, onSubmit: (issueKey: string, fields: string[]) => void) {
        super(app)
        this._onSubmit = onSubmit
    }

    onOpen() {
        const { contentEl } = this
        contentEl.createEl('h3', { text: 'Snapshot Issue' })
        contentEl.createEl('p', { text: 'Enter a Jira issue key and select which fields to include:' })

        let issueKey = ''

        new Setting(contentEl)
            .setName('Issue key')
            .addText(text => text
                .setPlaceholder('PROJ-123')
                .onChange(value => { issueKey = value.trim() }))

        // Fields selection
        const defaults = getDefaultSnapshotFields()
        const selectedFields: Record<string, boolean> = {}
        for (const [key, info] of Object.entries(SNAPSHOT_FIELDS)) {
            selectedFields[key] = defaults.includes(key)
        }

        contentEl.createEl('h4', { text: 'Fields to include:' })
        const fieldsGrid = contentEl.createDiv({ cls: 'ji-snapshot-fields-grid' })

        for (const [key, info] of Object.entries(SNAPSHOT_FIELDS)) {
            const row = fieldsGrid.createDiv({ cls: 'ji-snapshot-field-row' })
            const checkbox = row.createEl('input', { type: 'checkbox', attr: { id: `snap-field-${key}` } }) as HTMLInputElement
            checkbox.checked = selectedFields[key]
            checkbox.addEventListener('change', () => { selectedFields[key] = checkbox.checked })
            row.createEl('label', { text: info.label, attr: { for: `snap-field-${key}` } })
        }

        new Setting(contentEl)
            .addButton(button => button
                .setButtonText('Create snapshot')
                .setCta()
                .onClick(() => {
                    if (issueKey) {
                        const fields = Object.entries(selectedFields)
                            .filter(([_, v]) => v)
                            .map(([k]) => k)
                        this.close()
                        this._onSubmit(issueKey.toUpperCase(), fields)
                    } else {
                        new Notice('Please enter an issue key.')
                    }
                }))
    }

    onClose() {
        this.contentEl.empty()
    }
}

/**
 * Modal to input a JQL query and select fields for snapshot search/count.
 */
class SnapshotSearchModal extends Modal {
    private _onSubmit: (query: string, fields: string[]) => void

    constructor(app: App, onSubmit: (query: string, fields: string[]) => void) {
        super(app)
        this._onSubmit = onSubmit
    }

    onOpen() {
        const { contentEl } = this
        contentEl.createEl('h3', { text: 'Snapshot Search' })
        contentEl.createEl('p', { text: 'Enter a JQL query and select fields:' })

        let query = ''

        new Setting(contentEl)
            .setName('JQL query')
            .addText(text => text
                .setPlaceholder('project = PROJ ORDER BY updated DESC')
                .onChange(value => { query = value.trim() }))

        // Fields selection
        const defaults = getDefaultSnapshotFields()
        const selectedFields: Record<string, boolean> = {}
        for (const [key, info] of Object.entries(SNAPSHOT_FIELDS)) {
            selectedFields[key] = defaults.includes(key)
        }

        contentEl.createEl('h4', { text: 'Fields to include:' })
        const fieldsGrid = contentEl.createDiv({ cls: 'ji-snapshot-fields-grid' })

        for (const [key, info] of Object.entries(SNAPSHOT_FIELDS)) {
            const row = fieldsGrid.createDiv({ cls: 'ji-snapshot-field-row' })
            const checkbox = row.createEl('input', { type: 'checkbox', attr: { id: `snap-search-field-${key}` } }) as HTMLInputElement
            checkbox.checked = selectedFields[key]
            checkbox.addEventListener('change', () => { selectedFields[key] = checkbox.checked })
            row.createEl('label', { text: info.label, attr: { for: `snap-search-field-${key}` } })
        }

        new Setting(contentEl)
            .addButton(button => button
                .setButtonText('Create snapshot')
                .setCta()
                .onClick(() => {
                    if (query) {
                        const fields = Object.entries(selectedFields)
                            .filter(([_, v]) => v)
                            .map(([k]) => k)
                        this.close()
                        this._onSubmit(query, fields)
                    } else {
                        new Notice('Please enter a JQL query.')
                    }
                }))
    }

    onClose() {
        this.contentEl.empty()
    }
}