# feat: Offline mode & static snapshots

Closes #77, Closes #124

## What

Adds offline support and static snapshots so Jira data can be viewed without a network connection.

- **Offline cache** — every API response is transparently saved to `.obsidian/.jira-offline-cache.json`. When Jira is unreachable, the plugin renders the last known data with an "⚡ Offline" indicator. Enabled via Settings → Offline Mode.
- **Auto-sync** — optional background timer (default 30 min) scans vault for Jira keys and refreshes the cache.
- **`jira-snapshot`** — new fence block that stores Jira data as compact JSON directly in the note. Supports `issue`, `search`, and `count` types. Created via command palette, rendered as styled cards/tables. Has a 🔄 button to re-fetch in place.

## New commands

| Command | Description |
|---|---|
| `Fetch issue for offline` | Cache a single issue |
| `Sync all vault` | Scan vault and cache all found Jira keys |
| `Clear offline cache` | Wipe cached data |
| `Show offline stats` | Issue/search count and last sync time |
| `Create issue snapshot` | Insert `jira-snapshot` block for an issue |
| `Create search snapshot` | Insert `jira-snapshot` block for a JQL query |
| `Create count snapshot` | Insert `jira-snapshot` block with issue count |
| `Refresh snapshot at cursor` | Re-fetch and update the snapshot under cursor |

## Changes

**New files:** `offlineStore.ts`, `syncManager.ts`, `snapshotUtils.ts`, `snapshotFenceRenderer.ts`

**Modified:** `main.ts`, `settings.ts`, `settingsInterfaces.ts`, `objectsCache.ts`, renderers (`issueFenceRenderer`, `searchFenceRenderer`, `countFenceRenderer`, `renderingCommon`), `styles.css`, `README.md`

**Docs:** `docs-gen/docs/components/jira-snapshot.md`, `docs-gen/docs/configuration/offline-mode.md`

## Tests

52 new tests across 4 files (`offlineStore`, `snapshotUtils`, `syncManager`, `objectsCache`).

```
Test Suites: 12 passed, 12 total
Tests:       108 passed, 119 total
Build:       528.9kb ✅
```

No breaking changes. All new features are opt-in.
