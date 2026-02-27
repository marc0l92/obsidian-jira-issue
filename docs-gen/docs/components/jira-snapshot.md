---
sidebar_position: 6
---
# Jira Snapshot

This fence component renders a **static snapshot** of Jira data embedded directly in your note. Unlike other components, snapshots do not require a network connection — all data is stored as compact JSON inside the fence block itself.

## Use Cases

- View Jira issues offline, on a plane, or in a disconnected network
- Preserve a point-in-time record of issue state in your notes
- Share notes containing Jira data with people who have no Jira access

## Creating Snapshots

Use the Command Palette (`Ctrl+P` / `Cmd+P`) to create snapshots:

| Command | Description |
| :- | :- |
| `Snapshot issue` | Prompts for an issue key, fetches it, and inserts a snapshot block |
| `Snapshot search results` | Prompts for a JQL query, fetches results, and inserts a snapshot table |
| `Snapshot count` | Prompts for a JQL query and inserts a snapshot count badge |

When creating a snapshot you can **select which fields** to include. This keeps the JSON compact. Available fields:

`key`, `summary`, `status`, `issuetype`, `priority`, `assignee`, `reporter`, `created`, `updated`, `duedate`, `project`, `labels`, `components`, `description`, `resolution`, `fixVersions`, `environment`

## Snapshot Format

A snapshot block looks like this:

`````
````jira-snapshot
{
  "type": "issue",
  "source": "PROJ-123",
  "savedAt": 1709012345678,
  "fields": ["key", "summary", "status", "priority", "assignee"],
  "data": {
    "key": "PROJ-123",
    "fields": {
      "summary": "Fix the login bug",
      "status": { "name": "In Progress", "statusCategory": { "colorName": "blue" } },
      "priority": { "name": "High", "iconUrl": "..." },
      "assignee": { "displayName": "John Doe" }
    }
  }
}
````
`````

### Supported Types

| Type | `source` field | `data` field |
| :- | :- | :- |
| `issue` | Issue key (e.g. `PROJ-123`) | Stripped issue object or array of issues |
| `search` | JQL query | `{ issues: [...], total: N }` |
| `count` | JQL query | `{ total: N }` |

### Optional Properties

| Property | Description |
| :- | :- |
| `fields` | Array of field names included in data |
| `columns` | Search column configuration (for `search` type) |
| `label` | Custom label (for `count` type) |

## Refreshing Snapshots

Snapshots can be refreshed with fresh data from Jira:

- **🔄 Refresh button**: Click the refresh icon in the rendered snapshot footer (works in Reading and Live Preview modes)
- **Command**: `Refresh snapshot at cursor` — place cursor inside the raw fence block and run this command

Refreshing preserves the original field selection and replaces the JSON content with up-to-date data.

## Rendering

- **Issue snapshots** render as compact cards with a detail grid showing the selected fields
- **Search snapshots** render as tables with columns matching the selected fields
- **Count snapshots** render as inline tag badges

All snapshots display a footer with `📌 Snapshot · <date>` and a refresh button.
