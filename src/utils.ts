import { IJiraIssueAccountSettings } from "./interfaces/settingsInterfaces"
import { SettingsData } from "./settings"
import { IJiraIssue } from "./interfaces/issueInterfaces"
import RC from "./rendering/renderingCommon"
const colorsys = require('colorsys')

export function getAccountByAlias(alias: string): IJiraIssueAccountSettings {
    if (alias) {
        const account = SettingsData.accounts.find(account => account.alias.toUpperCase() === alias.toUpperCase())
        if (!account) {
            throw new Error(`No accounts found with alias: ${alias}`)
        }
        return account
    } else {
        return null
    }
}

export function getAccountByHost(host: string): IJiraIssueAccountSettings {
    if (host) {
        return SettingsData.accounts.find(account => account.host === host) || null
    } else {
        return null
    }
}

function randomBetween(min: number, max: number) {
    return Math.floor(Math.random() * (max - min + 1)) + min
}

export function getRandomHexColor(): string {
    return colorsys.hslToHex(randomBetween(0, 359), randomBetween(40, 100), randomBetween(45, 75))
}

export function getRandomRGBColor(): { r: number, g: number, b: number } {
    return colorsys.hslToRgb(randomBetween(0, 359), randomBetween(40, 100), randomBetween(45, 75))
}

function dateToStr(fullDate: string): string {
    if (fullDate) {
        const d = new Date(fullDate)
        return d.toLocaleDateString()
    }
    return fullDate || ''
}

export function formatIssueForClipboard(issue: IJiraIssue, template: string): string {
    const replacements: Record<string, string> = {
        '{key}': issue.key || '',
        '{summary}': issue.fields.summary || '',
        '{description}': issue.fields.description || '',
        '{status}': issue.fields.status?.name || '',
        '{assignee}': issue.fields.assignee?.displayName || '',
        '{reporter}': issue.fields.reporter?.displayName || '',
        '{priority}': issue.fields.priority?.name || '',
        '{type}': issue.fields.issuetype?.name || '',
        '{url}': RC.issueUrl(issue.account, issue.key),
        '{created}': dateToStr(issue.fields.created),
        '{updated}': dateToStr(issue.fields.updated),
        '{labels}': issue.fields.labels?.join(', ') || '',
        '{project}': issue.fields.project?.key || '',
    }

    let result = template
    for (const [placeholder, value] of Object.entries(replacements)) {
        result = result.replace(new RegExp(placeholder.replace(/[{}]/g, '\\$&'), 'g'), value)
    }

    return result
}

export function formatIssueForClipboardHtml(issue: IJiraIssue, template: string): string {
    const issueUrl = RC.issueUrl(issue.account, issue.key)

    const replacements: Record<string, string> = {
        '{key}': `<a href="${issueUrl}">${issue.key || ''}</a>`,
        '{summary}': escapeHtml(issue.fields.summary || ''),
        '{description}': escapeHtml(issue.fields.description || ''),
        '{status}': escapeHtml(issue.fields.status?.name || ''),
        '{assignee}': escapeHtml(issue.fields.assignee?.displayName || ''),
        '{reporter}': escapeHtml(issue.fields.reporter?.displayName || ''),
        '{priority}': escapeHtml(issue.fields.priority?.name || ''),
        '{type}': escapeHtml(issue.fields.issuetype?.name || ''),
        '{url}': `<a href="${issueUrl}">${issueUrl}</a>`,
        '{created}': escapeHtml(dateToStr(issue.fields.created)),
        '{updated}': escapeHtml(dateToStr(issue.fields.updated)),
        '{labels}': escapeHtml(issue.fields.labels?.join(', ') || ''),
        '{project}': escapeHtml(issue.fields.project?.key || ''),
    }

    let result = template
    for (const [placeholder, value] of Object.entries(replacements)) {
        result = result.replace(new RegExp(placeholder.replace(/[{}]/g, '\\$&'), 'g'), value)
    }

    // Convert newlines to <br> tags
    result = result.replace(/\n/g, '<br>')

    return result
}

function escapeHtml(text: string): string {
    const map: Record<string, string> = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#039;'
    }
    return text.replace(/[&<>"']/g, m => map[m])
}

