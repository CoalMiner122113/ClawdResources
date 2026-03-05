const test = require("node:test");
const assert = require("node:assert/strict");
const { runSkill, resolveRouting } = require("../index.js");

function mockJsonResponse(status, payload) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(payload)
  };
}

test("resolveRouting accepts life/code per-space config and defaultSpace", () => {
  const routing = resolveRouting({
    default_space: "life",
    life_space_config: {
      base_url: "https://life.atlassian.net",
      email: "life@example.com",
      token: "life-token",
      default_project: "LIFE"
    },
    code_space_config: {
      base_url: "https://code.atlassian.net",
      email: "code@example.com",
      token: "code-token",
      default_project: "CODE"
    }
  });

  assert.equal(routing.defaultSpace, "life");
  assert.equal(routing.spaces.life.defaultProject, "LIFE");
  assert.equal(routing.spaces.code.baseUrl, "https://code.atlassian.net");
});

test("createIssue routes to selected space and links issue to epic", async () => {
  const calls = [];
  const originalFetch = global.fetch;

  global.fetch = async (url, options) => {
    calls.push({ url, options });
    return mockJsonResponse(201, { id: "1001", key: "LIFE-101" });
  };

  try {
    const result = await runSkill({
      action: "createIssue",
      params: {
        space: "life",
        summary: "Track monthly budget",
        epicKey: "LIFE-100"
      },
      config: {
        spaces: {
          life: {
            base_url: "https://life.atlassian.net",
            email: "life@example.com",
            token: "life-token",
            default_project: "LIFE"
          },
          code: {
            base_url: "https://code.atlassian.net",
            email: "code@example.com",
            token: "code-token",
            default_project: "CODE"
          }
        },
        defaultSpace: "life"
      }
    });

    assert.equal(result.key, "LIFE-101");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://life.atlassian.net/rest/api/3/issue");

    const authHeader = calls[0].options.headers.Authorization;
    assert.ok(authHeader.startsWith("Basic "));

    const payload = JSON.parse(calls[0].options.body);
    assert.equal(payload.fields.project.key, "LIFE");
    assert.equal(payload.fields.parent.key, "LIFE-100");
    assert.equal(payload.fields.issuetype.name, "Story");
  } finally {
    global.fetch = originalFetch;
  }
});

test("transitionIssue resolves transition name before posting transition id", async () => {
  const calls = [];
  const originalFetch = global.fetch;

  global.fetch = async (url, options) => {
    calls.push({ url, options });

    if (url.endsWith("/transitions") && options.method === "GET") {
      return mockJsonResponse(200, {
        transitions: [
          { id: "11", name: "To Do" },
          { id: "31", name: "In Progress" }
        ]
      });
    }

    return mockJsonResponse(204, {});
  };

  try {
    await runSkill({
      action: "transitionIssue",
      params: {
        space: "code",
        issueKey: "CODE-7",
        transitionName: "In Progress"
      },
      config: {
        spaces: {
          code: {
            base_url: "https://code.atlassian.net",
            email: "code@example.com",
            token: "code-token",
            default_project: "CODE"
          }
        },
        defaultSpace: "code"
      }
    });

    assert.equal(calls.length, 2);
    assert.equal(calls[0].options.method, "GET");
    assert.equal(calls[1].options.method, "POST");

    const transitionPayload = JSON.parse(calls[1].options.body);
    assert.equal(transitionPayload.transition.id, "31");
  } finally {
    global.fetch = originalFetch;
  }
});
