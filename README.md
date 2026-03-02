# Obsidian jira-issue
![Test Status](https://github.com/marc0l92/obsidian-jira-issue/actions/workflows/ci.yaml/badge.svg)


This plugin allows you to track the progress of [Atlassian Jira](https://www.atlassian.com/software/jira) issues from your [Obsidian.md](https://obsidian.md/) notes.

<a href='https://ko-fi.com/marc0l92' target='_blank'><img height='35' style='border:0px;height:46px;' src='https://az743702.vo.msecnd.net/cdn/kofi3.png' border='0' alt='Buy Me a Coffee'></a>

![issues](./assets/issues.png)

![searchResults](./assets/searchResults2.png)

## Documentation
Check out the complete [documentation](https://marc0l92.github.io/obsidian-jira-issue) to start using Jira-Issue.

## Installation
From the obsidian app go in `Settings > Third-party plugins > Community Plugins > Browse` and search for `jira-issue`.

[Read more...](https://marc0l92.github.io/obsidian-jira-issue/docs/get-started/installation)

## Configuration

Use the plugin options to configure the connection to your Atlassian Jira server: host, username and password.

[Read more...](https://marc0l92.github.io/obsidian-jira-issue/docs/get-started/basic-authentication)

## Markdown Syntax

The plugin support the following components:

### 📃`jira-issue`:
- [Documentation](https://marc0l92.github.io/obsidian-jira-issue/docs/components/jira-issue)
- Example:
````
```jira-issue
AAA-111
AAA-222
https://my.jira-server.com/browse/BBB-333
# This is a comment
```
````

### 🔎`jira-search`
- [Documentation](https://marc0l92.github.io/obsidian-jira-issue/docs/components/jira-search)
- Simple example:
````
```jira-search
resolution = Unresolved AND assignee = currentUser() AND status = 'In Progress' order by priority DESC
    ```
````
- Advanced example:
````
```jira-search
type: TABLE
query: status = 'In Progress' order by priority DESC
limit: 15
columns: KEY, SUMMARY, -ASSIGNEE, -REPORTER, STATUS, NOTES
```
````

### 🔢`jira-count`
- [Documentation](https://marc0l92.github.io/obsidian-jira-issue/docs/components/jira-count)
- Example:
````
```jira-count
project = REF AND status changed to (Done, "Won't Fix", Archived, "Can't Reproduce", "PM Validated") after -14d
```
````

### 🏷️Inline issues
- [Documentation](https://marc0l92.github.io/obsidian-jira-issue/docs/components/inline-issue)
- Example:
````
With inline issue you can insert an issue like JIRA:OPEN-351 inside your text.
The plugin will detect urls like https://jira.secondlife.com/browse/OPEN-352 and render the issue as tags.
- [ ] Issue can be extended JIRA:OPEN-353 with the summary
- [x] Or compact JIRA:-OPEN-354 without the summary
- [ ] JIRA:-OPEN-355 use the `-` symbol before the issue key to make it compact
```
The plugin searches inside the note for those patterns and replace them
JIRA:-OPEN-356
```
````
![Inline issues](./assets/inlineIssues.png)

### 📌`jira-snapshot`
Static snapshots of Jira data embedded directly in your notes. Snapshots store a compact JSON copy of the issue/search/count data inside a fence block so it can be viewed **without any network access**.

- Create snapshots via commands: `Snapshot issue`, `Snapshot search results`, `Snapshot count`
- Select which fields to include (key, summary, status, priority, assignee, etc.)
- Refresh a snapshot by clicking the 🔄 button on the rendered block or using the `Refresh snapshot at cursor` command
- Example:
`````
````jira-snapshot
{
  "type": "issue",
  "source": "PROJ-123",
  "savedAt": 1709012345678,
  "fields": ["key","summary","status","priority","assignee"],
  "data": { "key": "PROJ-123", "fields": { "summary": "Fix login bug", "status": { "name": "In Progress" } } }
}
````
`````

## Offline Mode

The plugin supports an **offline mode** that caches Jira data locally so you can view issues even without network connectivity.

### Features
- **Persistent offline cache**: Issue and search data is saved to `.obsidian/.jira-offline-cache.json`
- **Automatic fallback**: When a Jira request fails, the plugin falls back to cached offline data with a 📦 indicator
- **Auto-sync**: Periodically scan all vault notes for Jira keys and pre-fetch data in the background
- **Manual commands**:
  - `Fetch all issues for offline mode` — download all issues referenced in the current note
  - `Sync all vault issues offline` — scan and fetch issues from all vault notes
  - `Clear offline cache` — remove all cached data
  - `Offline cache statistics` — show cache size info

### Configuration
Enable offline mode in `Settings > Jira Issue > Offline Mode`:
- **Enable offline mode** — toggle persistent caching
- **Enable auto-sync** — toggle periodic background synchronization
- **Auto-sync interval** — set the interval in minutes (default: 30)

## Contribution and Feedbacks

Feel free to share your experiences, feedbacks and suggestions in the by opening a GitHub issue.

Pull requests are welcome.

## License

Jira-Issue is licensed under the GNU AGPLv3 license. Refer to [LICENSE](https://github.com/marc0l92/obsidian-jira-issue/blob/master/LICENSE) for more information.
