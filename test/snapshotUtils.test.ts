jest.mock('obsidian', () => ({
    Notice: jest.fn(),
    Editor: jest.fn(),
}))
jest.mock('../src/settings', () => ({
    SettingsData: { searchResultsLimit: 50 },
}))
jest.mock('../src/client/jiraClient', () => ({
    default: {
        getIssue: jest.fn(),
        getSearchResults: jest.fn(),
    },
}))
jest.mock('../src/searchView', () => ({
    SearchView: jest.fn(),
}))

import {
    SNAPSHOT_FIELDS,
    getDefaultSnapshotFields,
    getSearchResultsLimit,
    stripIssueData,
    buildIssueSnapshotBlock,
    buildSearchSnapshotBlock,
    buildCountSnapshotBlock,
} from '../src/snapshotUtils'
import { ISnapshotBlock } from '../src/rendering/snapshotFenceRenderer'
import { IJiraIssue } from '../src/interfaces/issueInterfaces'

const kFakeDateNow = new Date(Date.UTC(2025, 5, 15, 10, 0, 0))

function createMockIssue(key: string): IJiraIssue {
    return {
        key,
        id: '12345',
        self: `https://jira.test.com/rest/api/2/issue/${key}`,
        account: {
            alias: 'test',
            host: 'https://jira.test.com',
            color: '#ff0000',
            priority: 1,
        },
        fields: {
            summary: `Summary for ${key}`,
            description: 'A detailed description',
            status: {
                name: 'In Progress',
                statusCategory: { colorName: 'blue' },
            },
            issuetype: {
                name: 'Bug',
                iconUrl: 'https://jira.test.com/bug.png',
            },
            priority: {
                name: 'High',
                iconUrl: 'https://jira.test.com/high.png',
            },
            assignee: {
                displayName: 'John Doe',
                emailAddress: 'john@test.com',
                active: true,
            },
            reporter: {
                displayName: 'Jane Smith',
                emailAddress: 'jane@test.com',
                active: true,
            },
            created: '2025-01-01T00:00:00.000+0000',
            updated: '2025-06-01T00:00:00.000+0000',
            duedate: '2025-12-31',
            project: {
                key: 'PROJ',
                name: 'Test Project',
            },
            labels: ['frontend', 'urgent'],
            components: [{ name: 'UI' }, { name: 'Auth' }],
            resolution: { name: 'Unresolved' },
            fixVersions: [{ name: 'v2.0', released: false }],
            environment: 'production',
        },
    } as unknown as IJiraIssue
}

describe('snapshotUtils', () => {
    beforeEach(() => {
        jest.useFakeTimers().setSystemTime(kFakeDateNow)
    })
    afterEach(() => {
        jest.useRealTimers()
    })

    describe('SNAPSHOT_FIELDS', () => {
        test('has expected field entries', () => {
            expect(SNAPSHOT_FIELDS.key).toBeDefined()
            expect(SNAPSHOT_FIELDS.summary).toBeDefined()
            expect(SNAPSHOT_FIELDS.status).toBeDefined()
            expect(SNAPSHOT_FIELDS.description).toBeDefined()
            expect(SNAPSHOT_FIELDS.key.defaultOn).toBe(true)
            expect(SNAPSHOT_FIELDS.description.defaultOn).toBe(false)
        })

        test('has correct labels', () => {
            expect(SNAPSHOT_FIELDS.summary.label).toBe('Summary')
            expect(SNAPSHOT_FIELDS.priority.label).toBe('Priority')
        })
    })

    describe('getDefaultSnapshotFields', () => {
        test('returns only fields with defaultOn=true', () => {
            const defaults = getDefaultSnapshotFields()
            expect(defaults).toContain('key')
            expect(defaults).toContain('summary')
            expect(defaults).toContain('status')
            expect(defaults).toContain('issuetype')
            expect(defaults).toContain('priority')
            expect(defaults).toContain('assignee')
            expect(defaults).not.toContain('description')
            expect(defaults).not.toContain('environment')
            expect(defaults).not.toContain('reporter')
        })
    })

    describe('getSearchResultsLimit', () => {
        test('returns the value from SettingsData', () => {
            expect(getSearchResultsLimit()).toBe(50)
        })
    })

    describe('stripIssueData', () => {
        test('strips to only selected fields', () => {
            const issue = createMockIssue('PROJ-1')
            const result = stripIssueData(issue, ['key', 'summary', 'status'])

            expect(result.key).toBe('PROJ-1')
            expect(result.fields.summary).toBe('Summary for PROJ-1')
            expect(result.fields.status.name).toBe('In Progress')
            // Fields not selected should not be present
            expect(result.fields.priority).toBeUndefined()
            expect(result.fields.assignee).toBeUndefined()
            expect(result.fields.description).toBeUndefined()
        })

        test('strips account to minimal info', () => {
            const issue = createMockIssue('PROJ-1')
            const result = stripIssueData(issue, ['key'])

            expect(result.account).toBeDefined()
            expect(result.account.alias).toBe('test')
            expect(result.account.host).toBe('https://jira.test.com')
            expect(result.account.color).toBe('#ff0000')
            // Should not have extra account fields
            expect(result.account.priority).toBeUndefined()
        })

        test('handles all fields', () => {
            const issue = createMockIssue('PROJ-1')
            const allFields = Object.keys(SNAPSHOT_FIELDS)
            const result = stripIssueData(issue, allFields)

            expect(result.key).toBe('PROJ-1')
            expect(result.fields.summary).toBe('Summary for PROJ-1')
            expect(result.fields.description).toBe('A detailed description')
            expect(result.fields.status.name).toBe('In Progress')
            expect(result.fields.issuetype.name).toBe('Bug')
            expect(result.fields.priority.name).toBe('High')
            expect(result.fields.assignee.displayName).toBe('John Doe')
            expect(result.fields.reporter.displayName).toBe('Jane Smith')
            expect(result.fields.created).toBe('2025-01-01T00:00:00.000+0000')
            expect(result.fields.updated).toBe('2025-06-01T00:00:00.000+0000')
            expect(result.fields.duedate).toBe('2025-12-31')
            expect(result.fields.project.key).toBe('PROJ')
            expect(result.fields.labels).toEqual(['frontend', 'urgent'])
            expect(result.fields.components).toEqual([{ name: 'UI' }, { name: 'Auth' }])
            expect(result.fields.resolution.name).toBe('Unresolved')
            expect(result.fields.fixVersions).toEqual([{ name: 'v2.0', released: false }])
            expect(result.fields.environment).toBe('production')
        })

        test('handles null fields gracefully', () => {
            const issue = createMockIssue('PROJ-1')
            issue.fields.assignee = null
            issue.fields.status = null
            issue.fields.priority = null
            const result = stripIssueData(issue, ['key', 'assignee', 'status', 'priority'])

            expect(result.fields.assignee).toBeNull()
            expect(result.fields.status).toBeNull()
            expect(result.fields.priority).toBeNull()
        })

        test('returns empty key field if key not selected', () => {
            const issue = createMockIssue('PROJ-1')
            const result = stripIssueData(issue, ['summary'])

            expect(result.key).toBeUndefined()
            expect(result.fields.summary).toBe('Summary for PROJ-1')
        })
    })

    describe('buildIssueSnapshotBlock', () => {
        test('builds valid snapshot block string', () => {
            const issue = createMockIssue('PROJ-1')
            const block = buildIssueSnapshotBlock('PROJ-1', issue, ['key', 'summary', 'status'])

            expect(block).toMatch(/^```jira-snapshot\n/)
            expect(block).toMatch(/\n```$/)

            const json = block.replace('```jira-snapshot\n', '').replace(/\n```$/, '')
            const parsed: ISnapshotBlock = JSON.parse(json)
            expect(parsed.type).toBe('issue')
            expect(parsed.source).toBe('PROJ-1')
            expect(parsed.savedAt).toBe(kFakeDateNow.getTime())
            expect(parsed.fields).toEqual(['key', 'summary', 'status'])
            expect(parsed.data.key).toBe('PROJ-1')
            expect(parsed.data.fields.summary).toBe('Summary for PROJ-1')
        })

        test('uses default fields when none specified', () => {
            const issue = createMockIssue('PROJ-1')
            const block = buildIssueSnapshotBlock('PROJ-1', issue)

            const json = block.replace('```jira-snapshot\n', '').replace(/\n```$/, '')
            const parsed: ISnapshotBlock = JSON.parse(json)
            expect(parsed.fields).toEqual(getDefaultSnapshotFields())
        })
    })

    describe('buildSearchSnapshotBlock', () => {
        test('builds valid search snapshot block', () => {
            const issues = [createMockIssue('PROJ-1'), createMockIssue('PROJ-2')]
            const searchResults = { issues, total: 2, startAt: 0, maxResults: 50 }
            const block = buildSearchSnapshotBlock(
                'project = PROJ',
                searchResults as any,
                undefined,
                ['key', 'summary', 'status']
            )

            expect(block).toMatch(/^```jira-snapshot\n/)
            const json = block.replace('```jira-snapshot\n', '').replace(/\n```$/, '')
            const parsed: ISnapshotBlock = JSON.parse(json)
            expect(parsed.type).toBe('search')
            expect(parsed.source).toBe('project = PROJ')
            expect(parsed.data.issues).toHaveLength(2)
            expect(parsed.data.total).toBe(2)
            expect(parsed.fields).toEqual(['key', 'summary', 'status'])
        })
    })

    describe('buildCountSnapshotBlock', () => {
        test('builds valid count snapshot block', () => {
            const block = buildCountSnapshotBlock('project = PROJ', 42, 'My Count')

            expect(block).toMatch(/^```jira-snapshot\n/)
            const json = block.replace('```jira-snapshot\n', '').replace(/\n```$/, '')
            const parsed: ISnapshotBlock = JSON.parse(json)
            expect(parsed.type).toBe('count')
            expect(parsed.source).toBe('project = PROJ')
            expect(parsed.data.total).toBe(42)
            expect(parsed.label).toBe('My Count')
            expect(parsed.savedAt).toBe(kFakeDateNow.getTime())
        })

        test('builds count block without label', () => {
            const block = buildCountSnapshotBlock('project = PROJ', 10)

            const json = block.replace('```jira-snapshot\n', '').replace(/\n```$/, '')
            const parsed: ISnapshotBlock = JSON.parse(json)
            expect(parsed.label).toBeUndefined()
        })
    })
})

export {}
