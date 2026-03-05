const DEFAULT_TIMEOUT_MS = 15000;

class JiraApiError extends Error {
  constructor(message, status, details) {
    super(message);
    this.name = "JiraApiError";
    this.status = status;
    this.details = details;
  }
}

function getRequiredConfig(config) {
  const merged = {
    baseUrl: config.baseUrl || process.env.JIRA_BASE_URL,
    email: config.email || process.env.JIRA_EMAIL,
    apiToken: config.apiToken || process.env.JIRA_API_TOKEN,
    timeoutMs: Number(config.timeoutMs || process.env.JIRA_TIMEOUT_MS || DEFAULT_TIMEOUT_MS)
  };

  const missing = [];
  if (!merged.baseUrl) missing.push("baseUrl (or JIRA_BASE_URL)");
  if (!merged.email) missing.push("email (or JIRA_EMAIL)");
  if (!merged.apiToken) missing.push("apiToken (or JIRA_API_TOKEN)");

  if (missing.length) {
    throw new Error(`Missing Jira configuration: ${missing.join(", ")}`);
  }

  return merged;
}

function normalizeBaseUrl(url) {
  return url.endsWith("/") ? url.slice(0, -1) : url;
}

function basicAuthHeader(email, apiToken) {
  return `Basic ${Buffer.from(`${email}:${apiToken}`).toString("base64")}`;
}

class JiraClient {
  constructor(config) {
    const required = getRequiredConfig(config || {});
    this.baseUrl = normalizeBaseUrl(required.baseUrl);
    this.timeoutMs = required.timeoutMs;
    this.defaultHeaders = {
      "Authorization": basicAuthHeader(required.email, required.apiToken),
      "Accept": "application/json",
      "Content-Type": "application/json"
    };
  }

  async request(method, path, body) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);

    const options = {
      method,
      headers: this.defaultHeaders,
      signal: controller.signal
    };

    if (body !== undefined) {
      options.body = JSON.stringify(body);
    }

    try {
      const response = await fetch(`${this.baseUrl}${path}`, options);
      const text = await response.text();
      const data = text ? safeJsonParse(text) : null;

      if (!response.ok) {
        throw new JiraApiError(
          `Jira API request failed: ${method} ${path}`,
          response.status,
          data || text
        );
      }

      return data;
    } catch (error) {
      if (error.name === "AbortError") {
        throw new JiraApiError("Jira API request timed out", 408, { timeoutMs: this.timeoutMs });
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  searchIssues(jql, options = {}) {
    const body = {
      jql,
      maxResults: options.maxResults || 20,
      fields: options.fields || ["summary", "status", "assignee", "priority", "issuetype", "updated"]
    };
    return this.request("POST", "/rest/api/3/search", body);
  }

  getIssue(issueKey, fields = ["summary", "description", "status", "assignee", "priority", "issuetype", "comment"]) {
    const query = new URLSearchParams({ fields: fields.join(",") }).toString();
    return this.request("GET", `/rest/api/3/issue/${encodeURIComponent(issueKey)}?${query}`);
  }

  addComment(issueKey, commentText) {
    return this.request("POST", `/rest/api/3/issue/${encodeURIComponent(issueKey)}/comment`, {
      body: {
        type: "doc",
        version: 1,
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: commentText }]
          }
        ]
      }
    });
  }

  transitionIssue(issueKey, transitionId) {
    return this.request("POST", `/rest/api/3/issue/${encodeURIComponent(issueKey)}/transitions`, {
      transition: { id: String(transitionId) }
    });
  }
}

function safeJsonParse(value) {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

async function runSkill(input) {
  const action = input.action;
  const params = input.params || {};
  const client = new JiraClient(input.config || {});

  switch (action) {
    case "searchIssues": {
      if (!params.jql) throw new Error("Missing params.jql for searchIssues");
      return client.searchIssues(params.jql, {
        maxResults: params.maxResults,
        fields: params.fields
      });
    }
    case "getIssue": {
      if (!params.issueKey) throw new Error("Missing params.issueKey for getIssue");
      return client.getIssue(params.issueKey, params.fields);
    }
    case "addComment": {
      if (!params.issueKey) throw new Error("Missing params.issueKey for addComment");
      if (!params.commentText) throw new Error("Missing params.commentText for addComment");
      return client.addComment(params.issueKey, params.commentText);
    }
    case "transitionIssue": {
      if (!params.issueKey) throw new Error("Missing params.issueKey for transitionIssue");
      if (!params.transitionId) throw new Error("Missing params.transitionId for transitionIssue");
      return client.transitionIssue(params.issueKey, params.transitionId);
    }
    default:
      throw new Error(`Unsupported action: ${action}`);
  }
}

function parseArgv(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const raw = argv[i];
    if (!raw.startsWith("--")) continue;
    const key = raw.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith("--")) {
      args[key] = true;
    } else {
      args[key] = next;
      i += 1;
    }
  }
  return args;
}

function toSkillInputFromCli(args) {
  const action = args.action;
  const params = {
    jql: args.jql,
    issueKey: args.issueKey,
    commentText: args.commentText,
    transitionId: args.transitionId,
    maxResults: args.maxResults ? Number(args.maxResults) : undefined
  };

  return {
    action,
    params,
    config: {
      baseUrl: args.baseUrl,
      email: args.email,
      apiToken: args.apiToken,
      timeoutMs: args.timeoutMs ? Number(args.timeoutMs) : undefined
    }
  };
}

async function runCli() {
  const args = parseArgv(process.argv.slice(2));

  if (args.help || !args.action) {
    console.log(`Usage:
  node index.js --action searchIssues --jql "project = DEMO ORDER BY updated DESC"
  node index.js --action getIssue --issueKey DEMO-123
  node index.js --action addComment --issueKey DEMO-123 --commentText "Investigating now"
  node index.js --action transitionIssue --issueKey DEMO-123 --transitionId 31

Config can be passed by args or env vars:
  --baseUrl / JIRA_BASE_URL
  --email / JIRA_EMAIL
  --apiToken / JIRA_API_TOKEN
  --timeoutMs / JIRA_TIMEOUT_MS
`);
    return;
  }

  try {
    const result = await runSkill(toSkillInputFromCli(args));
    console.log(JSON.stringify({ ok: true, data: result }, null, 2));
  } catch (error) {
    const payload = {
      ok: false,
      error: {
        type: error.name || "Error",
        message: error.message,
        status: error.status,
        details: error.details || null
      }
    };
    console.error(JSON.stringify(payload, null, 2));
    process.exitCode = 1;
  }
}

module.exports = {
  JiraApiError,
  JiraClient,
  runSkill,
  parseArgv,
  toSkillInputFromCli
};

if (require.main === module) {
  runCli();
}
