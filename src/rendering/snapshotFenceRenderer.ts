import { MarkdownPostProcessorContext, Notice, setIcon, TFile } from "obsidian"
import { toDefaultedIssue, IJiraIssue, IJiraSearchResults } from "../interfaces/issueInterfaces"
import { ESearchColumnsTypes, ESearchResultsRenderingTypes, SEARCH_COLUMNS_DESCRIPTION, IJiraIssueAccountSettings, ISearchColumn } from "../interfaces/settingsInterfaces"
import { renderTableColumn } from "./renderTableColumns"
import { SettingsData } from "../settings"
import RC, { JIRA_STATUS_COLOR_MAP, JIRA_STATUS_COLOR_MAP_BY_NAME } from "./renderingCommon"
import JiraClient from "../client/jiraClient"
import { ObsidianApp } from "../main"
import { stripIssueData, getSearchResultsLimit } from "../snapshotUtils"

const moment = require('moment')

/**
 * Snapshot format stored inside a ```jira-snapshot``` fence block:
 * {
 *   "type": "issue" | "search" | "count",
 *   "source": "PROJ-123" | "project = PROJ ORDER BY ...",
 *   "savedAt": 1709012345678,
 *   "data": <IJiraIssue | IJiraIssue[] | { total: number }>
 *   "columns"?: ISearchColumn[],
 *   "label"?: string
 * }
 */

export interface ISnapshotBlock {
    type: 'issue' | 'search' | 'count'
    source: string
    savedAt: number
    data: any
    fields?: string[]
    columns?: ISearchColumn[]
    label?: string
}

/**
 * Refreshes a snapshot fence block in-place by fetching fresh data from Jira,
 * then rewriting the fence content in the note file.
 */
async function refreshSnapshotInPlace(snapshot: ISnapshotBlock, el: HTMLElement, ctx: MarkdownPostProcessorContext): Promise<void> {
    const sectionInfo = ctx.getSectionInfo(el)
    if (!sectionInfo) {
        new Notice('Cannot locate snapshot block in the document')
        return
    }
    const filePath = ctx.sourcePath
    const file = ObsidianApp.vault.getAbstractFileByPath(filePath)
    if (!file || !(file instanceof TFile)) {
        new Notice('Cannot find file: ' + filePath)
        return
    }

    try {
        new Notice('🔄 Refreshing snapshot…')
        const fields = snapshot.fields || ['key', 'summary', 'status', 'issuetype', 'priority', 'assignee']
        let newSnapshotObj: ISnapshotBlock

        switch (snapshot.type) {
            case 'issue': {
                const issue = await JiraClient.getIssue(snapshot.source)
                newSnapshotObj = {
                    type: 'issue',
                    source: snapshot.source,
                    savedAt: Date.now(),
                    fields: fields,
                    data: stripIssueData(issue, fields),
                }
                break
            }
            case 'search': {
                const limit = getSearchResultsLimit()
                const searchResults = await JiraClient.getSearchResults(snapshot.source, { limit })
                newSnapshotObj = {
                    type: 'search',
                    source: snapshot.source,
                    savedAt: Date.now(),
                    fields: fields,
                    data: {
                        issues: searchResults.issues.map((i: IJiraIssue) => stripIssueData(i, fields)),
                        total: searchResults.total,
                    },
                    columns: snapshot.columns,
                    label: snapshot.label,
                }
                break
            }
            case 'count': {
                const countResults = await JiraClient.getSearchResults(snapshot.source, { limit: 0 })
                newSnapshotObj = {
                    type: 'count',
                    source: snapshot.source,
                    savedAt: Date.now(),
                    data: { total: countResults.total },
                    label: snapshot.label,
                }
                break
            }
            default:
                new Notice('Unknown snapshot type')
                return
        }

        const newContent = JSON.stringify(newSnapshotObj, null, 2)

        // Replace the fence block content in the file
        await ObsidianApp.vault.process(file, (fileContent: string) => {
            const lines = fileContent.split('\n')
            // sectionInfo.lineStart is the ```jira-snapshot line, sectionInfo.lineEnd is the closing ```
            const fenceStart = sectionInfo.lineStart
            const fenceEnd = sectionInfo.lineEnd

            // Build new lines: keep the opening ```jira-snapshot and closing ```, replace content between
            const before = lines.slice(0, fenceStart + 1) // includes ```jira-snapshot
            const after = lines.slice(fenceEnd)            // includes closing ``` and everything after
            return [...before, newContent, ...after].join('\n')
        })

        new Notice('✅ Snapshot refreshed')
    } catch (e) {
        console.error('Snapshot refresh failed:', e)
        new Notice('❌ Refresh failed: ' + e.message)
    }
}

function renderSnapshotMeta(parent: HTMLElement, snapshot: ISnapshotBlock, el: HTMLElement, ctx: MarkdownPostProcessorContext): void {
    const indicator = createDiv({ cls: 'ji-snapshot-indicator' })
    createSpan({ cls: 'ji-snapshot-icon', text: '📌', parent: indicator })
    createSpan({
        cls: 'ji-snapshot-text',
        text: `Snapshot · ${moment(snapshot.savedAt).format('lll')}`,
        parent: indicator,
    })

    // Refresh button
    const refreshBtn = createEl('button', {
        cls: 'ji-snapshot-refresh-btn',
        title: 'Refresh snapshot from Jira',
        parent: indicator,
    })
    setIcon(refreshBtn, 'sync-small')
    refreshBtn.addEventListener('click', async (e) => {
        e.preventDefault()
        e.stopPropagation()
        refreshBtn.addClass('is-spinning')
        refreshBtn.disabled = true
        try {
            await refreshSnapshotInPlace(snapshot, el, ctx)
        } finally {
            refreshBtn.removeClass('is-spinning')
            refreshBtn.disabled = false
        }
    })

    parent.appendChild(indicator)
}

function renderSnapshotIssue(el: HTMLElement, snapshot: ISnapshotBlock, ctx: MarkdownPostProcessorContext): void {
    const issues: any[] = Array.isArray(snapshot.data) ? snapshot.data : [snapshot.data]
    const elements: HTMLElement[] = []
    for (const issue of issues) {
        elements.push(renderCompactIssueCard(issue, snapshot.fields || []))
    }
    const container = RC.renderContainer(elements)
    el.replaceChildren(container)
    renderSnapshotMeta(el, snapshot, el, ctx)
}

/**
 * Renders a compact issue card from minimized snapshot data.
 * Supports any combination of fields.
 */
function renderCompactIssueCard(issue: any, fields: string[]): HTMLElement {
    const card = createDiv({ cls: 'ji-snapshot-card' })
    const f = issue.fields || {}

    // Header row: type icon + key + summary + status
    const headerRow = createDiv({ cls: 'ji-tags has-addons', parent: card })

    // Account color band
    if (issue.account && SettingsData.showColorBand) {
        createSpan({
            cls: `ji-tag ${RC.getTheme()} ji-band`,
            attr: { style: `background-color: ${issue.account.color || '#000'}` },
            title: issue.account.alias || '',
            parent: headerRow,
        })
    }

    // Issue type icon
    if (fields.includes('issuetype') && f.issuetype) {
        if (f.issuetype.iconUrl) {
            createEl('img', {
                cls: 'fit-content',
                attr: { src: f.issuetype.iconUrl, alt: f.issuetype.name },
                title: f.issuetype.name,
                parent: createSpan({ cls: `ji-tag ${RC.getTheme()} ji-sm-tag`, parent: headerRow }),
            })
        }
    }

    // Key
    if (fields.includes('key') && issue.key) {
        const host = issue.account?.host || ''
        const url = host ? `${host}/browse/${issue.key}` : ''
        createEl('a', {
            cls: `ji-tag is-link ${RC.getTheme()} no-wrap`,
            href: url,
            text: issue.key,
            title: url,
            parent: headerRow,
        })
    }

    // Summary
    if (fields.includes('summary') && f.summary) {
        createSpan({
            cls: `ji-tag ${RC.getTheme()} issue-summary`,
            text: f.summary,
            parent: headerRow,
        })
    }

    // Status
    if (fields.includes('status') && f.status) {
        const statusColor = JIRA_STATUS_COLOR_MAP_BY_NAME[f.status.name] ||
            JIRA_STATUS_COLOR_MAP[f.status.statusCategory?.colorName] ||
            'is-light'
        createSpan({
            cls: `ji-tag no-wrap ${statusColor}`,
            text: f.status.name,
            parent: headerRow,
        })
    }

    // Detail rows for extra fields
    const hasDetails = fields.some(field =>
        ['priority', 'assignee', 'reporter', 'created', 'updated', 'duedate',
         'project', 'labels', 'components', 'description', 'resolution',
         'fixVersions', 'environment'].includes(field)
    )

    if (hasDetails) {
        const details = createDiv({ cls: 'ji-snapshot-details', parent: card })

        if (fields.includes('priority') && f.priority) {
            renderDetailRow(details, 'Priority', f.priority.name)
        }
        if (fields.includes('assignee') && f.assignee) {
            renderDetailRow(details, 'Assignee', f.assignee.displayName)
        }
        if (fields.includes('reporter') && f.reporter) {
            renderDetailRow(details, 'Reporter', f.reporter.displayName)
        }
        if (fields.includes('project') && f.project) {
            renderDetailRow(details, 'Project', `${f.project.name} (${f.project.key})`)
        }
        if (fields.includes('created') && f.created) {
            renderDetailRow(details, 'Created', new Date(f.created).toLocaleDateString())
        }
        if (fields.includes('updated') && f.updated) {
            renderDetailRow(details, 'Updated', new Date(f.updated).toLocaleDateString())
        }
        if (fields.includes('duedate') && f.duedate) {
            renderDetailRow(details, 'Due Date', new Date(f.duedate).toLocaleDateString())
        }
        if (fields.includes('labels') && f.labels && f.labels.length > 0) {
            renderDetailRow(details, 'Labels', f.labels.join(', '))
        }
        if (fields.includes('components') && f.components && f.components.length > 0) {
            renderDetailRow(details, 'Components', f.components.map((c: any) => c.name).join(', '))
        }
        if (fields.includes('fixVersions') && f.fixVersions && f.fixVersions.length > 0) {
            renderDetailRow(details, 'Fix Versions', f.fixVersions.map((v: any) => v.name).join(', '))
        }
        if (fields.includes('resolution') && f.resolution) {
            renderDetailRow(details, 'Resolution', f.resolution.name)
        }
        if (fields.includes('environment') && f.environment) {
            renderDetailRow(details, 'Environment', f.environment)
        }
        if (fields.includes('description') && f.description) {
            const descBlock = createDiv({ cls: 'ji-snapshot-description-block', parent: details })
            createDiv({ cls: 'ji-snapshot-detail-label', text: 'Description', parent: descBlock })
            createDiv({ cls: 'ji-snapshot-description', text: f.description, parent: descBlock })
        }
    }

    return card
}

function renderDetailRow(parent: HTMLElement, label: string, value: string): void {
    const row = createDiv({ cls: 'ji-snapshot-detail-row', parent })
    createSpan({ cls: 'ji-snapshot-detail-label', text: label, parent: row })
    createSpan({ cls: 'ji-snapshot-detail-value', text: value, parent: row })
}

async function renderSnapshotSearch(el: HTMLElement, snapshot: ISnapshotBlock, ctx: MarkdownPostProcessorContext): Promise<void> {
    const issues: any[] = snapshot.data.issues || snapshot.data
    const fields = snapshot.fields || ['key', 'summary', 'status', 'issuetype', 'priority', 'assignee']

    const table = createEl('table', {
        cls: `table is-bordered is-striped is-narrow is-hoverable is-fullwidth ${RC.getTheme()}`
    })

    // Build column list from saved fields (skip key — it's always the first column)
    const columnFields = fields.filter(f => f !== 'key')

    // Header
    const header = createEl('tr', {
        parent: createEl('thead', { parent: table })
    })
    createEl('th', { text: 'Key', parent: header })
    for (const field of columnFields) {
        const label = SNAPSHOT_FIELD_LABELS[field] || field
        createEl('th', { text: label, parent: header })
    }

    // Body
    const tbody = createEl('tbody', { parent: table })
    for (const issue of issues) {
        const row = createEl('tr', { parent: tbody })
        const f = issue.fields || {}

        // Key
        const keyCell = createEl('td', { parent: row })
        const host = issue.account?.host || ''
        if (issue.key) {
            createEl('a', { cls: 'no-wrap', href: host ? `${host}/browse/${issue.key}` : '', text: issue.key, parent: keyCell })
        }

        // Other fields
        for (const field of columnFields) {
            const cell = createEl('td', { parent: row })
            renderFieldCell(cell, f, field)
        }
    }

    // Footer
    const footer = createDiv({ cls: 'search-footer' })
    const total = snapshot.data.total !== undefined ? snapshot.data.total : issues.length
    createDiv({ text: `Total results: ${total} · Snapshot`, parent: footer })

    el.replaceChildren(RC.renderContainer([table, footer]))
    renderSnapshotMeta(el, snapshot, el, ctx)
}

const SNAPSHOT_FIELD_LABELS: Record<string, string> = {
    summary: 'Summary', status: 'Status', issuetype: 'Type',
    priority: 'Priority', assignee: 'Assignee', reporter: 'Reporter',
    created: 'Created', updated: 'Updated', duedate: 'Due Date',
    project: 'Project', labels: 'Labels', components: 'Components',
    description: 'Description', resolution: 'Resolution',
    fixVersions: 'Fix Versions', environment: 'Environment',
}

function renderFieldCell(cell: HTMLElement, fields: any, fieldName: string): void {
    switch (fieldName) {
        case 'summary':
            cell.setText(fields.summary || '')
            break
        case 'status':
            if (fields.status) {
                const color = JIRA_STATUS_COLOR_MAP_BY_NAME[fields.status.name] ||
                    JIRA_STATUS_COLOR_MAP[fields.status.statusCategory?.colorName] || 'is-light'
                createSpan({ cls: `ji-tag no-wrap ${color}`, text: fields.status.name, parent: cell })
            }
            break
        case 'issuetype':
            if (fields.issuetype) {
                if (fields.issuetype.iconUrl) {
                    createEl('img', { attr: { src: fields.issuetype.iconUrl, alt: fields.issuetype.name }, cls: 'letter-height', parent: cell })
                    createSpan({ text: ' ' + fields.issuetype.name, parent: cell })
                } else {
                    cell.setText(fields.issuetype.name)
                }
            }
            break
        case 'priority':
            if (fields.priority) {
                if (fields.priority.iconUrl) {
                    createEl('img', { attr: { src: fields.priority.iconUrl, alt: fields.priority.name }, cls: 'letter-height', parent: cell })
                }
                createSpan({ text: ' ' + fields.priority.name, parent: cell })
            }
            break
        case 'assignee':
            cell.setText(fields.assignee?.displayName || 'Unassigned')
            break
        case 'reporter':
            cell.setText(fields.reporter?.displayName || '')
            break
        case 'created':
            cell.setText(fields.created ? new Date(fields.created).toLocaleDateString() : '')
            break
        case 'updated':
            cell.setText(fields.updated ? new Date(fields.updated).toLocaleDateString() : '')
            break
        case 'duedate':
            cell.setText(fields.duedate ? new Date(fields.duedate).toLocaleDateString() : '')
            break
        case 'project':
            cell.setText(fields.project ? `${fields.project.name}` : '')
            break
        case 'labels':
            cell.setText((fields.labels || []).join(', '))
            break
        case 'components':
            cell.setText((fields.components || []).map((c: any) => c.name).join(', '))
            break
        case 'resolution':
            cell.setText(fields.resolution?.name || '')
            break
        case 'fixVersions':
            cell.setText((fields.fixVersions || []).map((v: any) => v.name).join(', '))
            break
        case 'environment':
            cell.setText(fields.environment || '')
            break
        case 'description':
            const desc = fields.description || ''
            cell.setText(desc.length > 100 ? desc.substring(0, 100) + '…' : desc)
            break
        default:
            cell.setText('')
    }
}

function renderSnapshotCount(el: HTMLElement, snapshot: ISnapshotBlock, ctx: MarkdownPostProcessorContext): void {
    const total = typeof snapshot.data === 'number'
        ? snapshot.data
        : (snapshot.data.total !== undefined ? snapshot.data.total : 0)

    const tagsRow = createDiv('ji-tags has-addons')
    const label = snapshot.label || 'Count'
    createSpan({
        cls: `ji-tag is-link ${RC.getTheme()}`,
        text: label,
        title: snapshot.source,
        parent: tagsRow,
    })
    createSpan({
        cls: `ji-tag ${RC.getTheme()}`,
        text: total.toString(),
        title: snapshot.source,
        parent: tagsRow,
    })
    el.replaceChildren(RC.renderContainer([tagsRow]))
    renderSnapshotMeta(el, snapshot, el, ctx)
}

function renderSnapshotError(el: HTMLElement, message: string): void {
    const tagsRow = createDiv('ji-tags has-addons')
    createSpan({ cls: 'ji-tag is-delete is-danger', parent: tagsRow })
    createSpan({ cls: 'ji-tag is-danger is-light', text: 'Snapshot', parent: tagsRow })
    createSpan({ cls: 'ji-tag is-danger', text: message, parent: tagsRow })
    el.replaceChildren(RC.renderContainer([tagsRow]))
}

export const SnapshotFenceRenderer = async (source: string, el: HTMLElement, ctx: MarkdownPostProcessorContext): Promise<void> => {
    try {
        const snapshot: ISnapshotBlock = JSON.parse(source)

        switch (snapshot.type) {
            case 'issue':
                renderSnapshotIssue(el, snapshot, ctx)
                break
            case 'search':
                await renderSnapshotSearch(el, snapshot, ctx)
                break
            case 'count':
                renderSnapshotCount(el, snapshot, ctx)
                break
            default:
                renderSnapshotError(el, `Unknown snapshot type: ${(snapshot as any).type}`)
        }
    } catch (e) {
        renderSnapshotError(el, `Invalid snapshot data: ${e.message}`)
    }
}
