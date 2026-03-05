---
name: jira-openclaw-skill
description: Jira Cloud integration skill for OpenClaw with per-space routing (for example life and code). Use when OpenClaw must route Jira API calls to different credentials/projects, create epics, create issues under epics, add comments, transition issues, or run JQL while returning structured success and error payloads.
---

# Jira OpenClaw Skill

Implement Jira actions through `index.js` and return structured JSON for OpenClaw.

## Space-Based Routing Model

Use `space` to select credentials and defaults:
- `space: "life"` for personal epics/issues
- `space: "code"` for development epics/issues

Each space uses its own base URL and API token to isolate access.

Example config payload:

```json
{
  "defaultSpace": "life",
  "spaces": {
    "life": {
      "base_url": "https://yourlife.atlassian.net",
      "email": "you@example.com",
      "token": "<life-token>",
      "default_project": "LIFE",
      "epic_name_field": "customfield_10011"
    },
    "code": {
      "base_url": "https://yourcode.atlassian.net",
      "email": "you@example.com",
      "token": "<code-token>",
      "default_project": "CODE",
      "epic_name_field": "customfield_10011"
    }
  }
}
```

## Inputs

Pass one JSON payload:

```json
{
  "action": "createIssue",
  "params": {
    "space": "life",
    "epicKey": "LIFE-12",
    "summary": "Track monthly budget",
    "fields": {
      "customfield_10011": "value"
    }
  },
  "config": {
    "defaultSpace": "life",
    "spaces": {
      "life": {
        "base_url": "https://yourlife.atlassian.net",
        "email": "agent@company.com",
        "token": "<life-token>",
        "default_project": "LIFE"
      },
      "code": {
        "base_url": "https://yourcode.atlassian.net",
        "email": "agent@company.com",
        "token": "<code-token>",
        "default_project": "CODE"
      }
    }
  }
}
```

Supported `action` values:
- `searchIssues`
- `getIssue`
- `createEpic` (alias `create_epic`)
- `createIssue` (alias `create_issue`)
- `addComment` (alias `add_comment`)
- `transitionIssue` (alias `transition_issue`)

`transitionIssue` accepts either:
- `transitionId`
- `transitionName` (wrapper resolves ID by fetching issue transitions)

Epic linkage behavior in `createIssue`:
- If `epicLinkField` exists (param or space config), wrapper writes epic key to that custom field.
- Otherwise wrapper links by `fields.parent.key = epicKey`.

## Outputs

Success shape:

```json
{
  "ok": true,
  "data": { "...jira response...": true }
}
```

Error shape:

```json
{
  "ok": false,
  "error": {
    "type": "JiraApiError",
    "message": "Jira API request failed: POST /rest/api/3/issue",
    "status": 401,
    "details": { "errorMessages": ["..."], "errors": {} }
  }
}
```

## Example Flow: Project -> Epics -> Stories -> Issues

```json
{
  "action": "createEpic",
  "params": {
    "space": "life",
    "name": "Financial Goals 2026",
    "description": "Goals for finances in 2026"
  }
}
```

Then create issue under that epic:

```json
{
  "action": "createIssue",
  "params": {
    "space": "life",
    "epicKey": "LIFE-101",
    "summary": "Track monthly budget",
    "fields": {
      "customfield_10011": "value"
    }
  }
}
```

Then comment and transition:

```json
{
  "action": "addComment",
  "params": {
    "space": "life",
    "issueKey": "LIFE-102",
    "commentText": "Initial capture of plan..."
  }
}
```

```json
{
  "action": "transitionIssue",
  "params": {
    "space": "life",
    "issueKey": "LIFE-102",
    "transitionName": "In Progress"
  }
}
```

## Quick Verification

1. Run tests:

```bash
npm test
```

2. CLI smoke checks:

```bash
node index.js --action createEpic --space life --name "Financial Goals 2026" --description "Goals for finances in 2026"
node index.js --action createIssue --space life --epicKey LIFE-101 --summary "Track monthly budget" --fields '{"customfield_10011":"value"}'
node index.js --action transitionIssue --space life --issueKey LIFE-102 --transitionName "In Progress"
```

3. Optional env var style for single-space fallback:
- `JIRA_BASE_URL`
- `JIRA_EMAIL`
- `JIRA_API_TOKEN`
- `JIRA_DEFAULT_PROJECT`

## Coordination Notes

- Wrapper expects one action per call and routes by `space` before executing.
- Wrapper preserves Jira response payloads on success.
- Wrapper surfaces request failures in a structured error object.
- Use separate tokens per space to minimize accidental cross-project access.
