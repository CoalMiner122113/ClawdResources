const test = require("node:test");
const assert = require("node:assert/strict");
const { parseArgv, toSkillInputFromCli } = require("../index.js");

test("parseArgv handles key-value args", () => {
  const parsed = parseArgv(["--action", "getIssue", "--issueKey", "DEMO-1"]);
  assert.equal(parsed.action, "getIssue");
  assert.equal(parsed.issueKey, "DEMO-1");
});

test("toSkillInputFromCli maps action and params", () => {
  const input = toSkillInputFromCli({
    action: "searchIssues",
    jql: "project = DEMO",
    maxResults: "5",
    baseUrl: "https://example.atlassian.net",
    email: "a@example.com",
    apiToken: "abc"
  });

  assert.equal(input.action, "searchIssues");
  assert.equal(input.params.jql, "project = DEMO");
  assert.equal(input.params.maxResults, 5);
  assert.equal(input.config.baseUrl, "https://example.atlassian.net");
});
