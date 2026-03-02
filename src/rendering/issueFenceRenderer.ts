import { MarkdownPostProcessorContext } from "obsidian"
import { IJiraIssue } from "../interfaces/issueInterfaces"
import JiraClient from "../client/jiraClient"
import ObjectsCache from "../objectsCache"
import RC from "./renderingCommon"
import { COMMENT_REGEX, JIRA_KEY_REGEX } from "../interfaces/settingsInterfaces"

const ISSUE_REGEX = new RegExp(`^\\s*(${JIRA_KEY_REGEX})\\s*$`, 'i')
const ISSUE_LINK_REGEX = new RegExp(`\\/(${JIRA_KEY_REGEX})\\s*$`, 'i')

function getIssueKey(line: string): string | null {
    if (COMMENT_REGEX.test(line)) {
        return null
    }
    const matches = line.match(ISSUE_REGEX)
    if (matches) {
        return matches[1]
    }
    const matchesLink = line.match(ISSUE_LINK_REGEX)
    if (matchesLink) {
        return matchesLink[1]
    }
    return null
}

function updateRenderedIssues(el: HTMLElement, renderedItems: Record<string, HTMLElement>): void {
    if (!Object.isEmpty(renderedItems)) {
        el.replaceChildren(RC.renderContainer(Object.values(renderedItems)))
    } else {
        el.replaceChildren(RC.renderContainer([renderNoItems()]))
    }
}

function renderNoItems(): HTMLElement {
    const tagsRow = createDiv('ji-tags has-addons')
    createSpan({ cls: 'ji-tag is-danger is-light', text: 'JiraIssue', parent: tagsRow })
    createSpan({ cls: 'ji-tag is-danger', text: 'No valid issues found', parent: tagsRow })
    return tagsRow
}

export const IssueFenceRenderer = async (source: string, el: HTMLElement, ctx: MarkdownPostProcessorContext): Promise<void> => {
    const renderedItems: Record<string, HTMLElement> = {}
    for (const line of source.split('\n')) {
        const issueKey = getIssueKey(line)
        if (issueKey) {
            // 1. Synchronous RAM cache check (fast path)
            const cachedIssue = ObjectsCache.get(issueKey)
            if (cachedIssue) {
                if (cachedIssue.isError) {
                    renderedItems[issueKey] = RC.renderIssueError(issueKey, cachedIssue.data as string)
                } else {
                    renderedItems[issueKey] = RC.renderIssue(cachedIssue.data as IJiraIssue)
                }
            } else {
                // 2. Show loading, then try offline fallback or fetch from network
                renderedItems[issueKey] = RC.renderLoadingItem(issueKey)
                // Try offline store first, then network
                ObjectsCache.getWithOfflineFallback(issueKey).then(offlineItem => {
                    if (offlineItem && !offlineItem.isError) {
                        const wrapper = createDiv()
                        wrapper.appendChild(RC.renderIssue(offlineItem.data as IJiraIssue))
                        if (offlineItem.isOffline) {
                            wrapper.appendChild(RC.renderOfflineIndicator(offlineItem.updateTime))
                        }
                        renderedItems[issueKey] = wrapper
                        updateRenderedIssues(el, renderedItems)
                        // Also try to refresh from network in background
                        JiraClient.getIssue(issueKey).then(newIssue => {
                            const issue = ObjectsCache.add(issueKey, newIssue).data as IJiraIssue
                            const syncedWrapper = createDiv()
                            syncedWrapper.appendChild(RC.renderIssue(issue))
                            renderedItems[issueKey] = syncedWrapper
                            updateRenderedIssues(el, renderedItems)
                            RC.renderSyncedIndicator(syncedWrapper)
                        }).catch(() => { /* keep offline data */ })
                    } else {
                        // No offline data, fetch from network
                        JiraClient.getIssue(issueKey).then(newIssue => {
                            const issue = ObjectsCache.add(issueKey, newIssue).data as IJiraIssue
                            renderedItems[issueKey] = RC.renderIssue(issue)
                            updateRenderedIssues(el, renderedItems)
                        }).catch(err => {
                            ObjectsCache.add(issueKey, err, true)
                            renderedItems[issueKey] = RC.renderIssueError(issueKey, err)
                            updateRenderedIssues(el, renderedItems)
                        })
                    }
                })
            }
        }
    }
    updateRenderedIssues(el, renderedItems)
}
