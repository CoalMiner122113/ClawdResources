const DEFAULT_TIMEOUT_MS = 15000;
const DEFAULT_EPIC_NAME_FIELD = "customfield_10011";

class JiraApiError extends Error {
  constructor(message, status, details) {
    super(message);
    this.name = "JiraApiError";
    this.status = status;
    this.details = details;
  }
}

function safeJsonParse(value) {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function normalizeBaseUrl(url) {
  return url.endsWith("/") ? url.slice(0, -1) : url;
}

function basicAuthHeader(email, apiToken) {
  return `Basic ${Buffer.from(`${email}:${apiToken}`).toString("base64")}`;
}

function toAdfText(text) {
  if (!text) return undefined;
  return {
    type: "doc",
    version: 1,
    content: [
      {
        type: "paragraph",
        content: [{ type: "text", text: String(text) }]
      }
    ]
  };
}

function isNumericLike(value) {
  return typeof value === "number" || (typeof value === "string" && /^\d+$/.test(value));
}

function getEnvSpaceKey(space, suffix) {
  return `JIRA_${String(space).toUpperCase()}_${suffix}`;
}

function getRequiredConfig(config) {
  const merged = {
    baseUrl: config.baseUrl || process.env.JIRA_BASE_URL,
    email: config.email || process.env.JIRA_EMAIL,
    apiToken: config.apiToken || process.env.JIRA_API_TOKEN,
    timeoutMs: Number(config.timeoutMs || process.env.JIRA_TIMEOUT_MS || DEFAULT_TIMEOUT_MS),
    defaultProject: config.defaultProject || process.env.JIRA_DEFAULT_PROJECT,
    epicNameField: config.epicNameField || process.env.JIRA_EPIC_NAME_FIELD || DEFAULT_EPIC_NAME_FIELD,
    epicLinkField: config.epicLinkField || process.env.JIRA_EPIC_LINK_FIELD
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

function getSpaceConfig(space, rawConfig) {
  const key = String(space).toUpperCase();
  const merged = {
    baseUrl: rawConfig.baseUrl || rawConfig.base_url || process.env[getEnvSpaceKey(key, "BASE_URL")],
    email: rawConfig.email || process.env[getEnvSpaceKey(key, "EMAIL")],
    apiToken:
      rawConfig.apiToken ||
      rawConfig.api_token ||
      rawConfig.token ||
      process.env[getEnvSpaceKey(key, "API_TOKEN")],
    timeoutMs: Number(
      rawConfig.timeoutMs ||
        rawConfig.timeout_ms ||
        process.env[getEnvSpaceKey(key, "TIMEOUT_MS")] ||
        DEFAULT_TIMEOUT_MS
    ),
    defaultProject:
      rawConfig.defaultProject ||
      rawConfig.default_project ||
      process.env[getEnvSpaceKey(key, "DEFAULT_PROJECT")],
    epicNameField:
      rawConfig.epicNameField ||
      rawConfig.epic_name_field ||
      process.env[getEnvSpaceKey(key, "EPIC_NAME_FIELD")] ||
      DEFAULT_EPIC_NAME_FIELD,
    epicLinkField:
      rawConfig.epicLinkField ||
      rawConfig.epic_link_field ||
      process.env[getEnvSpaceKey(key, "EPIC_LINK_FIELD")]
  };

  const missing = [];
  if (!merged.baseUrl) missing.push("baseUrl");
  if (!merged.email) missing.push("email");
  if (!merged.apiToken) missing.push("apiToken/token");

  if (missing.length) {
    throw new Error(`Missing Jira space configuration for '${space}': ${missing.join(", ")}`);
  }

  return merged;
}

class JiraClient {
  constructor(config) {
    const required = getRequiredConfig(config || {});
    this.baseUrl = normalizeBaseUrl(required.baseUrl);
    this.timeoutMs = required.timeoutMs;
    this.defaultProject = required.defaultProject;
    this.epicNameField = required.epicNameField;
    this.epicLinkField = required.epicLinkField;
    this.defaultHeaders = {
      Authorization: basicAuthHeader(required.email, required.apiToken),
      Accept: "application/json",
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
        throw new JiraApiError(`Jira API request failed: ${method} ${path}`, response.status, data || text);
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

  createIssue(fields) {
    return this.request("POST", "/rest/api/3/issue", { fields });
  }

  addComment(issueKey, commentText) {
    return this.request("POST", `/rest/api/3/issue/${encodeURIComponent(issueKey)}/comment`, {
      body: toAdfText(commentText)
    });
  }

  listTransitions(issueKey) {
    return this.request("GET", `/rest/api/3/issue/${encodeURIComponent(issueKey)}/transitions`);
  }

  transitionIssue(issueKey, transitionId) {
    return this.request("POST", `/rest/api/3/issue/${encodeURIComponent(issueKey)}/transitions`, {
      transition: { id: String(transitionId) }
    });
  }
}

function resolveRouting(config) {
  const spaces =
    config.spaces ||
    config.spaceConfigs ||
    config.space_configs ||
    {
      life: config.lifeSpaceConfig || config.life_space_config,
      code: config.codeSpaceConfig || config.code_space_config
    };

  const normalizedSpaces = {};
  Object.entries(spaces || {}).forEach(([name, spaceConfig]) => {
    if (spaceConfig) {
      normalizedSpaces[name] = getSpaceConfig(name, spaceConfig);
    }
  });

  if (!Object.keys(normalizedSpaces).length) {
    const single = getRequiredConfig(config || {});
    normalizedSpaces.default = single;
  }

  const defaultSpace =
    config.defaultSpace || config.default_space || process.env.JIRA_DEFAULT_SPACE || Object.keys(normalizedSpaces)[0];

  if (!normalizedSpaces[defaultSpace]) {
    throw new Error(`Configured default space '${defaultSpace}' does not exist in space config`);
  }

  return {
    defaultSpace,
    spaces: normalizedSpaces
  };
}

class JiraApi {
  constructor(config) {
    this.routing = resolveRouting(config || {});
    this.clients = new Map();
  }

  resolveSpace(space) {
    return space || this.routing.defaultSpace;
  }

  getClient(space) {
    const resolvedSpace = this.resolveSpace(space);
    if (!this.routing.spaces[resolvedSpace]) {
      throw new Error(`Unknown Jira space '${resolvedSpace}'. Available: ${Object.keys(this.routing.spaces).join(", ")}`);
    }

    if (!this.clients.has(resolvedSpace)) {
      this.clients.set(resolvedSpace, new JiraClient(this.routing.spaces[resolvedSpace]));
    }

    return { space: resolvedSpace, client: this.clients.get(resolvedSpace) };
  }

  resolveProjectKey(space, projectKey) {
    if (projectKey) return projectKey;
    const config = this.routing.spaces[space];
    if (config.defaultProject) return config.defaultProject;
    throw new Error(`Missing projectKey. No default project configured for space '${space}'`);
  }

  createEpicFields(space, params) {
    const projectKey = this.resolveProjectKey(space, params.projectKey);
    const config = this.routing.spaces[space];
    const fields = {
      project: { key: projectKey },
      summary: params.name,
      issuetype: { name: params.issueType || "Epic" },
      ...(params.description ? { description: toAdfText(params.description) } : {}),
      ...(params.fields || {})
    };

    if (!fields[config.epicNameField]) {
      fields[config.epicNameField] = params.name;
    }

    return fields;
  }

  createIssueFields(space, params) {
    const projectKey = this.resolveProjectKey(space, params.projectKey);
    const config = this.routing.spaces[space];
    const fields = {
      project: { key: projectKey },
      summary: params.summary,
      issuetype: { name: params.issueType || "Story" },
      ...(params.description ? { description: toAdfText(params.description) } : {}),
      ...(params.fields || {})
    };

    if (params.epicKey) {
      const epicLinkField = params.epicLinkField || config.epicLinkField;
      if (epicLinkField) {
        fields[epicLinkField] = params.epicKey;
      } else {
        fields.parent = { key: params.epicKey };
      }
    }

    return fields;
  }

  async resolveTransitionId(client, issueKey, transition) {
    if (isNumericLike(transition)) {
      return String(transition);
    }

    const data = await client.listTransitions(issueKey);
    const transitions = data.transitions || [];

    const exact = transitions.find((item) => item.name.toLowerCase() === String(transition).toLowerCase());
    if (exact) return exact.id;

    const fuzzy = transitions.find((item) => item.name.toLowerCase().includes(String(transition).toLowerCase()));
    if (fuzzy) return fuzzy.id;

    throw new Error(
      `Transition '${transition}' not found for issue ${issueKey}. Available: ${transitions
        .map((item) => item.name)
        .join(", ")}`
    );
  }

  searchIssues(params) {
    const { client } = this.getClient(params.space);
    if (!params.jql) throw new Error("Missing params.jql for searchIssues");
    return client.searchIssues(params.jql, {
      maxResults: params.maxResults,
      fields: params.fields
    });
  }

  getIssue(params) {
    const { client } = this.getClient(params.space);
    if (!params.issueKey) throw new Error("Missing params.issueKey for getIssue");
    return client.getIssue(params.issueKey, params.fields);
  }

  createEpic(params) {
    const { space, client } = this.getClient(params.space);
    if (!params.name) throw new Error("Missing params.name for createEpic");
    const fields = this.createEpicFields(space, params);
    return client.createIssue(fields);
  }

  createIssue(params) {
    const { space, client } = this.getClient(params.space);
    if (!params.summary) throw new Error("Missing params.summary for createIssue");
    const fields = this.createIssueFields(space, params);
    return client.createIssue(fields);
  }

  addComment(params) {
    const { client } = this.getClient(params.space);
    if (!params.issueKey) throw new Error("Missing params.issueKey for addComment");
    if (!params.commentText) throw new Error("Missing params.commentText for addComment");
    return client.addComment(params.issueKey, params.commentText);
  }

  async transitionIssue(params) {
    const { client } = this.getClient(params.space);
    if (!params.issueKey) throw new Error("Missing params.issueKey for transitionIssue");
    const transitionRef = params.transitionId || params.transitionName || params.transition;
    if (!transitionRef) {
      throw new Error("Missing params.transitionId or params.transitionName for transitionIssue");
    }

    const transitionId = await this.resolveTransitionId(client, params.issueKey, transitionRef);
    return client.transitionIssue(params.issueKey, transitionId);
  }
}

async function runSkill(input) {
  const action = input.action;
  const params = input.params || {};
  const jira = new JiraApi(input.config || {});

  switch (action) {
    case "searchIssues":
      return jira.searchIssues(params);
    case "getIssue":
      return jira.getIssue(params);
    case "createEpic":
    case "create_epic":
      return jira.createEpic(params);
    case "createIssue":
    case "create_issue":
      return jira.createIssue(params);
    case "addComment":
    case "add_comment":
      return jira.addComment(params);
    case "transitionIssue":
    case "transition_issue":
      return jira.transitionIssue(params);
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

function parseJsonArg(value, fallback) {
  if (!value) return fallback;
  const parsed = safeJsonParse(value);
  return parsed === null ? fallback : parsed;
}

function toSkillInputFromCli(args) {
  const action = args.action;
  const params = {
    space: args.space,
    jql: args.jql,
    issueKey: args.issueKey,
    name: args.name,
    summary: args.summary,
    description: args.description,
    issueType: args.issueType,
    projectKey: args.projectKey,
    epicKey: args.epicKey,
    epicLinkField: args.epicLinkField,
    commentText: args.commentText,
    transitionId: args.transitionId,
    transitionName: args.transitionName,
    maxResults: args.maxResults ? Number(args.maxResults) : undefined,
    fields: parseJsonArg(args.fields, undefined)
  };

  return {
    action,
    params,
    config: {
      baseUrl: args.baseUrl,
      email: args.email,
      apiToken: args.apiToken,
      timeoutMs: args.timeoutMs ? Number(args.timeoutMs) : undefined,
      defaultProject: args.defaultProject,
      spaces: parseJsonArg(args.spacesJson, undefined),
      defaultSpace: args.defaultSpace
    }
  };
}

async function runCli() {
  const args = parseArgv(process.argv.slice(2));

  if (args.help || !args.action) {
    console.log(`Usage:
  node index.js --action createEpic --space life --name "Financial Goals 2026" --description "Goals for finances in 2026"
  node index.js --action createIssue --space life --epicKey LIFE-100 --summary "Track monthly budget" --fields '{"customfield_10011":"value"}'
  node index.js --action transitionIssue --space life --issueKey LIFE-101 --transitionName "In Progress"

Core params:
  --space life|code
  --projectKey LIFE
  --epicKey LIFE-100
  --fields '{"customfield_12345":"value"}'

Config can be passed by args, env vars, or --spacesJson:
  --baseUrl / JIRA_BASE_URL
  --email / JIRA_EMAIL
  --apiToken / JIRA_API_TOKEN
  --timeoutMs / JIRA_TIMEOUT_MS
  --defaultProject / JIRA_DEFAULT_PROJECT
  --spacesJson '{"life":{"base_url":"...","email":"...","token":"...","default_project":"LIFE"},"code":{...}}'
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
  JiraApi,
  resolveRouting,
  runSkill,
  parseArgv,
  parseJsonArg,
  toSkillInputFromCli,
  toAdfText
};

if (require.main === module) {
  runCli();
}
