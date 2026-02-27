import { MarkdownPostProcessorContext } from "obsidian"
import { IJiraSearchResults } from "../interfaces/issueInterfaces"
import JiraClient from "../client/jiraClient"
import ObjectsCache from "../objectsCache"
import RC from "./renderingCommon"
import { SearchView } from "../searchView"

function renderSearchCount(el: HTMLElement, searchResults: IJiraSearchResults, searchView: SearchView): void {
    const tagsRow = createDiv('ji-tags has-addons')
    RC.renderAccountColorBand(searchResults.account, tagsRow)
    if (searchView.label !== '') {
        createSpan({ cls: `ji-tag is-link ${RC.getTheme()}`, text: searchView.label || `Count`, title: searchView.query, parent: tagsRow })
    }
    createSpan({ cls: `ji-tag ${RC.getTheme()}`, text: searchResults.total.toString(), title: searchView.query, parent: tagsRow })
    el.replaceChildren(RC.renderContainer([tagsRow]))
}

export const CountFenceRenderer = async (source: string, el: HTMLElement, ctx: MarkdownPostProcessorContext): Promise<void> => {
    // console.log(`Search query: ${source}`)
    const searchView = SearchView.fromString(source)

    // 1. Synchronous RAM cache check (fast path)
    const cachedSearchResults = ObjectsCache.get(searchView.getCacheKey())
    if (cachedSearchResults) {
        if (cachedSearchResults.isError) {
            RC.renderSearchError(el, cachedSearchResults.data as string, searchView)
        } else {
            renderSearchCount(el, (cachedSearchResults.data as IJiraSearchResults), searchView)
        }
    } else {
        // 2. Show loading first, then try offline or network
        el.replaceChildren(RC.renderLoadingItem('Loading...'))

        const offlineItem = await ObjectsCache.getSearchWithOfflineFallback(searchView.getCacheKey())
        if (offlineItem && !offlineItem.isError) {
            renderSearchCount(el, (offlineItem.data as IJiraSearchResults), searchView)
            if (offlineItem.isOffline) {
                el.appendChild(RC.renderOfflineIndicator(offlineItem.updateTime))
            }
            // Also try to refresh from network in background
            JiraClient.getSearchResults(searchView.query, { limit: 1 }).then(newSearchResults => {
                const searchResults = ObjectsCache.addSearchResults(searchView.getCacheKey(), newSearchResults).data as IJiraSearchResults
                renderSearchCount(el, searchResults, searchView)
                RC.renderSyncedIndicator(el)
            }).catch(() => { /* keep offline data */ })
        } else {
            // No offline data, fetch from network
            JiraClient.getSearchResults(searchView.query, { limit: 1 }).then(newSearchResults => {
                const searchResults = ObjectsCache.addSearchResults(searchView.getCacheKey(), newSearchResults).data as IJiraSearchResults
                renderSearchCount(el, searchResults, searchView)
            }).catch(err => {
                ObjectsCache.addSearchResults(searchView.getCacheKey(), err, true)
                RC.renderSearchError(el, err, searchView)
            })
        }
    }
}
