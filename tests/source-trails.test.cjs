"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {execFileSync} = require("node:child_process");
const {readFileSync} = require("node:fs");
const {join} = require("node:path");
const model = require("../web/source/source-model.js");
const projects = require("../web/projects/projects.json").projects;
const shell = readFileSync(join(__dirname, "../web/source/index.html"), "utf8");

test("source routes are closed over the three published courses", () => {
  assert.deepEqual(model.trails.map(t => t.id), ["vllm", "sglang", "mooncake"]);
  for (const id of ["__proto__", "constructor", "VLLM", null, "../", "<b>"]) {
    assert.equal(model.select(id), model.trails[0]);
  }
  for (const id of ["walkthrough", "lab", "contribute"]) assert.ok(shell.includes('id="' + id + '"'));
  assert.match(model.reviewed, /^\d{4}-\d{2}-\d{2}$/);
});

const examples = {
  vllm: "assert trace(9, 3) == [(3, False), (3, False), (3, True)]\nassert trace(7, 4) == [(4, False), (3, True)]",
  sglang: 'assert admit(q, 4) == (["A"], "STOP")\nassert admit([q[0], q[2], q[1]], 4) == (["A", "C"], "STOP")',
  mooncake: 'assert [status(*t) for t in [(0,0,1),(0,1,1),(1,0,1)]] == ["WAITING", "FAILED", "COMPLETED"]'
};

for (const trail of model.trails) {
  const {name, id, lab, issue} = trail;
  test(name + " links each observation to a pinned line range", () => {
    assert.equal(model.select(id), trail);
    assert.ok(projects.some(p => p.id === trail.project));
    assert.ok(shell.includes("https://github.com/" + trail.repo + "/releases/tag/" + trail.tag));
    assert.match(trail.commit, /^[0-9a-f]{40}$/);
    assert.ok(trail.steps.length >= 4);
    const seen = new Set();
    for (const step of trail.steps) {
      assert.ok(step.refs.length >= 2);
      for (const ref of step.refs) {
        const url = new URL(model.sourceURL(trail, ref));
        assert.equal(url.origin, "https://github.com");
        assert.equal(url.pathname, "/" + trail.repo + "/blob/" + trail.commit + "/" + ref.path);
        assert.equal(url.hash, "#L" + ref.start + "-L" + ref.end);
        assert.ok(ref.start > 0 && ref.end >= ref.start);
        assert.ok(!seen.has(url.href));
        seen.add(url.href);
      }
    }
  });

  test(name + " has bilingual explanations, a runnable lab and reproducible changes", () => {
    const fields = [
      trail.title, trail.scope, lab.prompt, ...lab.options, lab.explanation,
      lab.change, lab.check, lab.debug, issue.title, issue.level, issue.advice,
      lab.probe.task,
      ...trail.steps.flatMap(step => [step.title, step.body, step.observe])
    ];
    for (const field of fields) {
      assert.match(field.zh, /[\u4e00-\u9fff]/);
      assert.match(field.en, /[a-z]/i);
      assert.doesNotMatch(field.en, /[\u4e00-\u9fff]/);
    }
    assert.equal(lab.options.length, 3);
    assert.ok(lab.options[lab.answer]);
    assert.ok(lab.probe.code.length > 0);
    assert.ok(trail.steps.flatMap(step => step.refs).some(ref =>
      ref.path === lab.probe.ref.path && ref.start <= lab.probe.ref.start && ref.end >= lab.probe.ref.end));
    const printed = execFileSync("python3", ["-I", "-c", lab.code + "\n" + examples[id]], {encoding: "utf8"});
    assert.equal(printed.trim(), lab.expected);
  });

  test(name + " distinguishes live upstream filters from reviewed issues and PRs", () => {
    const query = new URL(model.issuesURL(trail));
    assert.equal(query.origin + query.pathname, "https://github.com/" + trail.repo + "/issues");
    assert.equal(query.searchParams.get("q"), 'is:issue is:open label:"good first issue" no:assignee sort:updated-desc');
    assert.equal(new URL(model.issuesURL(trail, false)).searchParams.get("q"), "is:issue is:open sort:updated-desc");
    assert.ok(issue.number > 0);
    assert.ok(issue.prs.length > 0);
    for (const [number, state] of issue.prs) {
      assert.ok(number > 0 && ["open", "closed", "merged"].includes(state));
    }
  });
}
