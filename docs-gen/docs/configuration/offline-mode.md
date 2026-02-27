---
sidebar_position: 5
---
# Offline Mode

The plugin supports an offline mode that caches Jira data locally so you can view issues even without network connectivity.

## How It Works

When offline mode is enabled, every Jira response (issues and search results) is automatically persisted to a local file:

```
.obsidian/.jira-offline-cache.json
```

When a Jira request fails (e.g. no network), the plugin falls back to cached data and displays a **📦 Offline** indicator with the cache timestamp. When the network returns and a fresh response is received, you'll see a brief **✅ Synced** indicator.

## Settings

| Setting | Description | Default |
| :- | :- | :- |
| **Enable offline mode** | Toggle persistent caching of Jira data | `false` |
| **Enable auto-sync** | Periodically scan vault and pre-fetch issue data | `false` |
| **Auto-sync interval** | Interval in minutes between sync cycles | `30` |

## Commands

| Command | Description |
| :- | :- |
| `Fetch all issues for offline mode` | Download all issues referenced in the currently active note |
| `Sync all vault issues offline` | Scan all vault notes for Jira issue keys and fetch them all |
| `Clear offline cache` | Remove all persisted offline data |
| `Offline cache statistics` | Show the number of cached issues and search results |

## Auto-Sync

When auto-sync is enabled, the plugin periodically:

1. Scans all markdown files in the vault for Jira issue keys (e.g. `PROJ-123`)
2. Fetches fresh data for each key from Jira
3. Updates both the in-memory cache and the offline store

The first sync runs 15 seconds after plugin load, then repeats at the configured interval.

Auto-sync runs silently in the background. You can also trigger a manual sync at any time from settings or via the command palette.

## Cache Details

- Data is stored per-issue and per-search-query
- Each entry includes the data, a timestamp (`savedAt`), and the source (`online`)
- The `lastFullSync` field tracks when the last complete sync was performed
- The file is read into memory on first access and written back on every update
- Clearing the cache removes the file entirely

## Indicators

| Indicator | Meaning |
| :- | :- |
| 📦 Offline · saved _date_ | Data is from offline cache (network request failed) |
| ✅ Synced · _time_ | Fresh data was just fetched, replacing offline data (auto-hides after 4 seconds) |
