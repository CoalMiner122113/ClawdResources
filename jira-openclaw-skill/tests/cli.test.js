const test = require("node:test");
const assert = require("node:assert/strict");
const { parseArgv, toSkillInputFromCli } = require("../index.js");

test("parseArgv handles key-value args", () => {
  const parsed = parseArgv(["--action", "getIssue", "--issueKey", "DEMO-1"]);
  assert.equal(parsed.action, "getIssue");
  assert.equal(parsed.issueKey, "DEMO-1");
});

test("toSkillInputFromCli maps space routing and JSON fields", () => {
  const input = toSkillInputFromCli({
    action: "createIssue",
    space: "life",
    summary: "Track monthly budget",
    epicKey: "LIFE-100",
    fields: "{\"customfield_10011\":\"value\"}",
    spacesJson:
      "{\"life\":{\"base_url\":\"https://life.atlassian.net\",\"email\":\"a@example.com\",\"token\":\"abc\",\"default_project\":\"LIFE\"}}"
  });

  assert.equal(input.action, "createIssue");
  assert.equal(input.params.space, "life");
  assert.equal(input.params.summary, "Track monthly budget");
  assert.equal(input.params.epicKey, "LIFE-100");
  assert.equal(input.params.fields.customfield_10011, "value");
  assert.equal(input.config.spaces.life.default_project, "LIFE");
});
