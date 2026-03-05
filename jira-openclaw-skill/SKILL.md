---
name: jira-openclaw-skill
description: Jira Cloud integration skill for OpenClaw that wraps Jira REST API calls with a single Node.js entry point. Use when OpenClaw needs to search issues, fetch issue details, add comments, or transition issue status while standardizing auth, request/response shape, and error handling.
---

# Jira OpenClaw Skill

Implement Jira actions through `index.js` and return structured JSON for OpenClaw.

## Inputs

Pass one JSON payload to the wrapper:

```json
{
  "action": "searchIssues",
  "params": {
    "jql": "project = DEMO ORDER BY updated DESC",
    "maxResults": 10
  },
  "config": {
    "baseUrl": "https://your-domain.atlassian.net",
    "email": "agent@company.com",
    "apiToken": "<jira-api-token>",
    "timeoutMs": 15000
  }
}
```

Supported `action` values:
- `searchIssues`
- `getIssue`
- `addComment`
- `transitionIssue`

`config` can be provided in payload or environment variables:
- `JIRA_BASE_URL`
- `JIRA_EMAIL`
- `JIRA_API_TOKEN`
- `JIRA_TIMEOUT_MS` (optional)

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
    "message": "Jira API request failed: POST /rest/api/3/search",
    "status": 401,
    "details": { "errorMessages": ["..."], "errors": {} }
  }
}
```

## Quick Verification

1. Set env vars:

```bash
export JIRA_BASE_URL="https://your-domain.atlassian.net"
export JIRA_EMAIL="agent@company.com"
export JIRA_API_TOKEN="<jira-api-token>"
```

PowerShell equivalent:

```powershell
$env:JIRA_BASE_URL="https://your-domain.atlassian.net"
$env:JIRA_EMAIL="agent@company.com"
$env:JIRA_API_TOKEN="<jira-api-token>"
```

2. Run a search:

```bash
node index.js --action searchIssues --jql "project = DEMO ORDER BY updated DESC"
```

3. Fetch one issue:

```bash
node index.js --action getIssue --issueKey DEMO-1
```

4. Validate local test harness:

```bash
npm test
```

## Coordination Notes

- Wrapper expects a single action per call and maps it to one Jira REST endpoint.
- Wrapper returns raw Jira payload on success, with no hidden mutation.
- Failures are surfaced as structured errors for predictable handling by OpenClaw.
- Keep this skill self-contained; add new Jira operations in `index.js` with explicit input validation.

