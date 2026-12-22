// Run: node --test
const { test } = require("node:test"), assert = require("node:assert");
const { spawnSync, execFileSync } = require("child_process");
const fs = require("fs"), os = require("os"), path = require("path");

function home() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "amma-")), repo = path.join(dir, "repo");
  fs.mkdirSync(repo);
  execFileSync("git", ["init", "-q"], { cwd: repo });
  const run = (args, input, at = "2026-12-22T14:00:00", env = {}) => {
    const r = spawnSync("node", [path.join(__dirname, "amma.js"), ...args], {
      input, cwd: repo, encoding: "utf8",
      env: { ...process.env, CLAUDE_CONFIG_DIR: dir, AMMA_NOW: at, AMMA_DEBUG: "1", ...env },
    });
    assert.equal(r.stderr, "");
    return r.stdout;
  };
  const send = (e, at, env) => { const o = run([], JSON.stringify({ session_id: "s", cwd: repo, ...e }), at, env); return o ? JSON.parse(o) : null; };
  return {
    repo, report: (at) => run(["report"], "", at),
    prompt: (at, env) => (send({ hook_event_name: "UserPromptSubmit", prompt: "hi" }, at, env) || {}).systemMessage,
    edit: (f) => send({ hook_event_name: "PostToolUse", tool_name: "Edit", tool_input: { file_path: f } }),
    ran: (command, stdout = "") => send({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command }, tool_response: { stdout } }),
    broke: (command) => send({ hook_event_name: "PostToolUseFailure", tool_name: "Bash", tool_input: { command }, error: "Exit code 1" }),
    try: (command, at) => { const o = send({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command } }, at); return o ? o.hookSpecificOutput.permissionDecision : "ok"; },
  };
}

test("stops an untested commit once, then lets it through", () => {
  const h = home(); h.edit("a.js");
  assert.equal(h.try('git commit -m "x"'), "deny");
  assert.equal(h.try('git commit -m "x"'), "ok");
  h.edit("a.js");
  assert.equal(h.try('git commit -m "x"'), "deny");
});
test("a passing test clears it, a failing one does not", () => {
  const h = home(); h.edit("a.py"); h.broke("pytest -q");
  assert.equal(h.try("git commit -m x"), "deny");
  h.edit("a.py"); h.ran("pytest -q", "3 passed");
  assert.equal(h.try("git commit -m x"), "ok");
});
test("a hidden failure is still a failure", () => {
  const h = home(); h.edit("a.js"); h.ran("npm test | tail -5", "Tests: 2 failed, 9 passed");
  assert.equal(h.try("git commit -m x"), "deny");
  const k = home(); k.edit("a.js"); k.ran("npm test", "0 failed, 9 passed");
  assert.equal(k.try("git commit -m x"), "ok");
});
test("testing in the same line counts, but only with &&", () => {
  const h = home(); h.edit("a.go");
  assert.equal(h.try("go test ./... && git commit -m x"), "ok");
  assert.equal(h.try("go test ./...; git commit -m x"), "deny");
});
test("docs do not need tests", () => { const h = home(); h.edit("README.md"); assert.equal(h.try("git commit -m x"), "ok"); });
test("words in quotes are not commands", () => {
  const h = home(); h.edit("a.js");
  assert.equal(h.try('echo "git commit --no-verify; rm -rf /"'), "ok");
  h.ran('echo "npm test"');
  assert.equal(h.try("git commit -F - <<'EOF'\nran npm test && git push --force\nEOF"), "deny");
});
test("keeps .env out of git", () => {
  const h = home(); fs.writeFileSync(path.join(h.repo, ".env"), "K=1"); fs.writeFileSync(path.join(h.repo, ".env.example"), "K=");
  assert.equal(h.try("git add .env"), "deny");
  assert.equal(h.try("git add ."), "deny");
  assert.equal(h.try("git add .env.example"), "ok");
  execFileSync("git", ["add", "-f", ".env"], { cwd: h.repo });
  assert.equal(h.try("git commit -m x"), "deny");
  execFileSync("git", ["rm", "-q", "--cached", ".env"], { cwd: h.repo });
  fs.writeFileSync(path.join(h.repo, ".gitignore"), ".env\n");
  assert.equal(h.try("git add ."), "ok");
});
test("asks before risky commands", () => {
  const h = home();
  for (const c of ["git push --force", "git push -f origin main", "git push origin +main", "git commit --no-verify -m x", "git commit -nm x", "rm -rf ~", "rm -rf .", "sudo rm -rf /", 'rm -fr "$HOME"']) assert.equal(h.try(c), "ask", c);
  for (const c of ["git push --force-with-lease", "git push origin main", "git commit -m x", "git commit -am x", "rm -rf node_modules", "rm -rf ./dist", "rm a.txt", "git reset --hard"]) assert.equal(h.try(c), "ok", c);
  fs.writeFileSync(path.join(h.repo, "a.js"), "1");
  assert.equal(h.try("git reset --hard"), "ask");
  assert.equal(h.try("git clean -fd"), "ask");
});
test("knows when not to deploy", () => {
  const h = home();
  assert.equal(h.try("vercel --prod", "2026-12-22T14:00:00"), "ok");
  assert.equal(h.try("vercel --prod", "2026-12-22T23:30:00"), "ask");
  assert.equal(h.try("npm publish", "2026-12-25T17:00:00"), "ask");
});
test("sends you to bed once a night", () => {
  const h = home();
  assert.match(h.prompt("2026-12-22T01:12:00"), /1:12 am/);
  assert.equal(h.prompt("2026-12-22T01:30:00"), undefined);
  assert.match(h.prompt("2026-12-23T01:00:00"), /sleep/);
  assert.equal(home().prompt("2026-12-22T01:12:00", { AMMA_QUIET: "1" }), undefined);
});
test("notices three hours without a break", () => {
  const h = home(); let said;
  for (let m = 0; m <= 180; m += 15) said = h.prompt(new Date(+new Date("2026-12-22T14:00:00") + m * 60e3).toISOString());
  assert.match(said, /3 h 0 min/);
  const k = home(); k.prompt("2026-12-22T09:00:00"); assert.equal(k.prompt("2026-12-22T14:00:00"), undefined);
});
test("writes a report card with straight edges", () => {
  const h = home(); h.prompt("2026-12-22T14:00:00"); h.edit("a.js"); h.try("git commit -m x"); h.ran("npm test", "ok");
  const card = h.report("2026-12-22T15:00:00");
  assert.match(card, /1 \(1 passed\)/); assert.match(card, /1x tried to commit untested code/);
  assert.equal(new Set(card.trim().split("\n").map((l) => l.length)).size, 1);
  assert.match(home().report("2026-12-22T15:00:00"), /Nothing today/);
});
test("bad input never breaks your session", () => {
  const r = spawnSync("node", [path.join(__dirname, "amma.js")], { input: "nonsense", encoding: "utf8", env: { ...process.env, AMMA_DEBUG: "" } });
  assert.equal(r.status, 0); assert.equal(r.stdout, "");
});
