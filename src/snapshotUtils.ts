import { Editor, Notice } from 'obsidian'
import JiraClient from './client/jiraClient'
import { IJiraIssue, IJiraSearchResults } from './interfaces/issueInterfaces'
import { ISnapshotBlock } from './rendering/snapshotFenceRenderer'
import { SettingsData } from './settings'
import { SearchView } from './searchView'

/**
 * Helper to access SettingsData.searchResultsLimit without direct import from main.
 */
export function getSearchResultsLimit(): number {
    return SettingsData.searchResultsLimit
}

/**
 * All available snapshot fields for an issue.
 */
export const SNAPSHOT_FIELDS: Record<string, { label: string, defaultOn: boolean }> = {
    key:          { label: 'Key',            defaultOn: true },
    summary:      { label: 'Summary',        defaultOn: true },
    status:       { label: 'Status',         defaultOn: true },
    issuetype:    { label: 'Type',           defaultOn: true },
    priority:     { label: 'Priority',       defaultOn: true },
    assignee:     { label: 'Assignee',       defaultOn: true },
    reporter:     { label: 'Reporter',       defaultOn: false },
    created:      { label: 'Created',        defaultOn: false },
    updated:      { label: 'Updated',        defaultOn: false },
    duedate:      { label: 'Due Date',       defaultOn: false },
    project:      { label: 'Project',        defaultOn: false },
    labels:       { label: 'Labels',         defaultOn: false },
    components:   { label: 'Components',     defaultOn: false },
    description:  { label: 'Description',    defaultOn: false },
    resolution:   { label: 'Resolution',     defaultOn: false },
    fixVersions:  { label: 'Fix Versions',   defaultOn: false },
    environment:  { label: 'Environment',    defaultOn: false },
}

/**
 * Returns the default set of enabled field names.
 */
export function getDefaultSnapshotFields(): string[] {
    return Object.entries(SNAPSHOT_FIELDS)
        .filter(([_, v]) => v.defaultOn)
        .map(([k]) => k)
}

/**
 * Strips an IJiraIssue down to only the fields needed for a compact snapshot.
 * The account object is also minimized to just host, alias, color.
 */
export function stripIssueData(issue: IJiraIssue, fields: string[]): Record<string, any> {
    const result: Record<string, any> = {}

    if (fields.includes('key')) {
        result.key = issue.key
    }

    const f: Record<string, any> = {}

    if (fields.includes('summary'))     f.summary = issue.fields.summary
    if (fields.includes('description')) f.description = issue.fields.description || ''
    if (fields.includes('status'))      f.status = issue.fields.status ? {
        name: issue.fields.status.name,
        statusCategory: { colorName: issue.fields.status.statusCategory?.colorName || '' },
    } : null
    if (fields.includes('issuetype'))   f.issuetype = issue.fields.issuetype ? {
        name: issue.fields.issuetype.name,
        iconUrl: issue.fields.issuetype.iconUrl || '',
    } : null
    if (fields.includes('priority'))    f.priority = issue.fields.priority ? {
        name: issue.fields.priority.name,
        iconUrl: issue.fields.priority.iconUrl || '',
    } : null
    if (fields.includes('assignee'))    f.assignee = issue.fields.assignee ? {
        displayName: issue.fields.assignee.displayName,
    } : null
    if (fields.includes('reporter'))    f.reporter = issue.fields.reporter ? {
        displayName: issue.fields.reporter.displayName,
    } : null
    if (fields.includes('created'))     f.created = issue.fields.created
    if (fields.includes('updated'))     f.updated = issue.fields.updated
    if (fields.includes('duedate'))     f.duedate = issue.fields.duedate
    if (fields.includes('project'))     f.project = issue.fields.project ? {
        key: issue.fields.project.key,
        name: issue.fields.project.name,
    } : null
    if (fields.includes('labels'))      f.labels = issue.fields.labels || []
    if (fields.includes('components'))  f.components = (issue.fields.components || []).map(c => ({ name: c.name }))
    if (fields.includes('resolution'))  f.resolution = issue.fields.resolution ? {
        name: issue.fields.resolution.name,
    } : null
    if (fields.includes('fixVersions')) f.fixVersions = (issue.fields.fixVersions || []).map(v => ({
        name: v.name,
        released: v.released,
    }))
    if (fields.includes('environment')) f.environment = issue.fields.environment || ''

    result.fields = f

    // Minimal account info for color band rendering
    if (issue.account) {
        result.account = {
            alias: issue.account.alias || '',
            host: issue.account.host || '',
            color: issue.account.color || '#000000',
        }
    }

    return result
}

/**
 * Generates a ```jira-snapshot``` fence block string for a single issue.
 */
export function buildIssueSnapshotBlock(issueKey: string, issue: IJiraIssue, fields?: string[]): string {
    const selectedFields = fields || getDefaultSnapshotFields()
    const snapshot: ISnapshotBlock = {
        type: 'issue',
        source: issueKey,
        savedAt: Date.now(),
        fields: selectedFields,
        data: stripIssueData(issue, selectedFields),
    }
    return '```jira-snapshot\n' + JSON.stringify(snapshot, null, 2) + '\n```'
}

/**
 * Generates a ```jira-snapshot``` fence block string for search results.
 */
export function buildSearchSnapshotBlock(query: string, searchResults: IJiraSearchResults, searchView?: SearchView, fields?: string[]): string {
    const selectedFields = fields || getDefaultSnapshotFields()
    const snapshot: ISnapshotBlock = {
        type: 'search',
        source: query,
        savedAt: Date.now(),
        fields: selectedFields,
        data: {
            issues: searchResults.issues.map(i => stripIssueData(i, selectedFields)),
            total: searchResults.total,
        },
    }
    if (searchView && searchView.columns.length > 0) {
        snapshot.columns = searchView.columns
    }
    if (searchView && searchView.label) {
        snapshot.label = searchView.label
    }
    return '```jira-snapshot\n' + JSON.stringify(snapshot, null, 2) + '\n```'
}

/**
 * Generates a ```jira-snapshot``` fence block string for a count.
 */
export function buildCountSnapshotBlock(query: string, total: number, label?: string): string {
    const snapshot: ISnapshotBlock = {
        type: 'count',
        source: query,
        savedAt: Date.now(),
        data: { total },
        label: label || undefined,
    }
    return '```jira-snapshot\n' + JSON.stringify(snapshot, null, 2) + '\n```'
}

/**
 * Finds the jira-snapshot fence block surrounding the cursor position.
 * Returns { startLine, endLine } or null.
 */
export function findSnapshotBlockAtCursor(editor: Editor): { startLine: number, endLine: number } | null {
    const cursor = editor.getCursor()
    const lineCount = editor.lineCount()

    let startLine = -1
    for (let i = cursor.line; i >= 0; i--) {
        const line = editor.getLine(i).trim()
        if (line === '```jira-snapshot') {
            startLine = i
            break
        }
        if (line.startsWith('```') && line !== '```jira-snapshot' && i !== cursor.line) {
            break
        }
    }
    if (startLine === -1) return null

    let endLine = -1
    for (let i = startLine + 1; i < lineCount; i++) {
        const line = editor.getLine(i).trim()
        if (line === '```') {
            endLine = i
            break
        }
    }
    if (endLine === -1) return null

    if (cursor.line < startLine || cursor.line > endLine) return null
    return { startLine, endLine }
}

/**
 * Refreshes a snapshot block at cursor position by re-fetching data from Jira.
 * Preserves the same fields selection from the original snapshot.
 */
export async function refreshSnapshotAtCursor(editor: Editor): Promise<void> {
    const block = findSnapshotBlockAtCursor(editor)
    if (!block) {
        new Notice('JiraIssue: No snapshot block found at cursor position.')
        return
    }

    const lines: string[] = []
    for (let i = block.startLine + 1; i < block.endLine; i++) {
        lines.push(editor.getLine(i))
    }
    const jsonStr = lines.join('\n')

    let snapshot: ISnapshotBlock
    try {
        snapshot = JSON.parse(jsonStr)
    } catch (e) {
        new Notice('JiraIssue: Invalid snapshot JSON.')
        return
    }

    new Notice(`JiraIssue: Refreshing snapshot (${snapshot.type}: ${snapshot.source})...`)

    // Preserve the fields selection from the original snapshot
    const fields = snapshot.fields || getDefaultSnapshotFields()

    try {
        let newBlock: string

        switch (snapshot.type) {
            case 'issue': {
                const issue = await JiraClient.getIssue(snapshot.source)
                newBlock = buildIssueSnapshotBlock(snapshot.source, issue, fields)
                break
            }
            case 'search': {
                const results = await JiraClient.getSearchResults(
                    snapshot.source,
                    { limit: SettingsData.searchResultsLimit }
                )
                newBlock = buildSearchSnapshotBlock(snapshot.source, results, undefined, fields)
                // Preserve columns and label
                if (snapshot.columns || snapshot.label) {
                    const parsed: ISnapshotBlock = JSON.parse(
                        newBlock.replace('```jira-snapshot\n', '').replace('\n```', '')
                    )
                    if (snapshot.columns) parsed.columns = snapshot.columns
                    if (snapshot.label) parsed.label = snapshot.label
                    newBlock = '```jira-snapshot\n' + JSON.stringify(parsed, null, 2) + '\n```'
                }
                break
            }
            case 'count': {
                const results = await JiraClient.getSearchResults(snapshot.source, { limit: 1 })
                newBlock = buildCountSnapshotBlock(snapshot.source, results.total, snapshot.label)
                break
            }
            default:
                new Notice('JiraIssue: Unknown snapshot type.')
                return
        }

        const from = { line: block.startLine, ch: 0 }
        const to = { line: block.endLine, ch: editor.getLine(block.endLine).length }
        editor.replaceRange(newBlock, from, to)
        new Notice('JiraIssue: Snapshot refreshed ✅')
    } catch (e) {
        new Notice(`JiraIssue: Error refreshing snapshot: ${e}`)
    }
}
