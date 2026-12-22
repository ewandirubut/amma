#!/usr/bin/env node
// Amma: a caring mother for Claude Code. No dependencies, no network, no extra model calls.
const fs = require("fs"), path = require("path"), os = require("os");
const { execFileSync } = require("child_process");

const HOME = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");
const LOG = path.join(HOME, "amma", "log.jsonl");
const NAME = process.env.AMMA_CALLS_ME || "kanna";
const now = () => (process.env.AMMA_NOW ? new Date(process.env.AMMA_NOW) : new Date());
const MIN = 60e3, HOUR = 60 * MIN;

const CODE = /\.(js|jsx|ts|tsx|mjs|cjs|vue|svelte|py|ipynb|rb|go|rs|java|kt|kts|swift|c|h|cc|cpp|hpp|cs|php|scala|ex|exs|dart|lua|sh|sql|zig|hs|clj)$/i;
const TEST = /^(?:(?:npm|pnpm|yarn|bun)(?: run)? test\S*|(?:(?:npx|pnpm|yarn|bunx|uv run|poetry run|bundle exec) )?(?:jest|vitest|pytest|rspec|phpunit|mocha|ava|tox|playwright test)\b|\S*\/(?:jest|vitest|pytest|phpunit|rspec)\b|python3? -m (?:pytest|unittest)|node (?:\S+ )*--test\b|(?:go|cargo|dotnet|mix|deno|swift|flutter|rails|sbt) test\b|cargo nextest|ctest\b|make (?:test|check)\b|(?:mvn|\.\/mvnw|gradle|\.\/gradlew)\b.*\b(?:test|verify|check)\b)/;
const DEPLOY = /^(?:(?:npx )?(?:vercel|netlify)\b.*--prod|(?:npm|pnpm|yarn|cargo) publish\b|kubectl apply\b|terraform apply\b|(?:fly|flyctl|firebase|serverless|sls|cdk|(?:npx )?wrangler) deploy\b)/;
const SECRET_FILE = /(^|\/)\.env(\.(?!example$|sample$|template$|dist$)[\w.-]+)?$/;

// ---------- memory ----------
function read() {
  try {
    return fs.readFileSync(LOG, "utf8").split("\n").flatMap((l) => {
      try { return l ? [JSON.parse(l)] : []; } catch { return []; }
    });
  } catch { return []; }
}
function note(input, kind, extra) {
  fs.mkdirSync(path.dirname(LOG), { recursive: true });
  try {
    if (fs.statSync(LOG).size > 2e6) {
      const keep = fs.readFileSync(LOG, "utf8").split("\n");
      fs.writeFileSync(LOG, keep.slice(keep.length >> 1).join("\n"));
    }
  } catch {}
  fs.appendFileSync(LOG, JSON.stringify({ t: +now(), s: input.session_id, d: input.cwd, k: kind, ...extra }) + "\n");
}

// ---------- small helpers ----------
const git = (cwd, ...args) => {
  try { return execFileSync("git", args, { cwd, encoding: "utf8", timeout: 4000, stdio: ["ignore", "pipe", "ignore"] }); }
  catch { return ""; }
};
const lines = (s) => s.split("\n").filter(Boolean);
const count = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const clock = (d) => d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).replace(/\s/g, " ").toLowerCase();
const span = (ms) => { const m = Math.round(ms / MIN); return m < 60 ? count(m, "minute") : `${Math.floor(m / 60)} h ${m % 60} min`; };

// Split a shell line into commands. Text in quotes and heredocs is blanked, so a commit message can't fool her.
function commands(line) {
  const clean = line
    .replace(/<<-?\s*(['"]?)(\w+)\1[\s\S]*?\n\s*\2(?=\s|$)/g, " ")
    .replace(/\\\n/g, " ")
    .replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, (q) => (/^['"][\w./~$*-]+['"]$/.test(q) ? q.slice(1, -1) : "_"));
  const parts = clean.split(/(&&|\|\||;|\||\n|\(|\))/);
  const out = [];
  for (let i = 0; i < parts.length; i += 2) {
    const text = parts[i].trim().replace(/\s+/g, " ").replace(/^(?:(?:sudo|time|env|command) |\w+=\S* )+/, "");
    if (text) out.push({ text, after: parts[i + 1] || "" });
  }
  return out;
}
const gitArgs = (text, sub) => {
  const m = text.match(new RegExp(`^git (?:-C \\S+ |-c \\S+ |--\\S+ )*${sub}\\b(.*)$`));
  return m ? m[1] : null;
};
const has = (args, long, short) => args.split(" ").some((a) => a === long || (short && /^-[a-zA-Z]+$/.test(a) && a.includes(short)));

// ---------- what she knows about this session ----------
function untested(log, session) {
  const mine = log.filter((e) => e.s === session);
  let edited = new Set(), lastEdit = -1, lastTest = null, warned = -1;
  mine.forEach((e, i) => {
    if (e.k === "edit") { edited.add(e.f); lastEdit = i; }
    if (e.k === "test") { lastTest = e.ok; if (e.ok) { edited = new Set(); lastEdit = -1; } }
    if (e.k === "catch" && e.r === "untested") warned = i;
  });
  return { files: edited.size, failed: lastTest === false, warned: warned > lastEdit };
}

// ---------- before a command runs ----------
function before(input) {
  const line = (input.tool_input && input.tool_input.command) || "";
  const cmds = commands(line), cwd = input.cwd, d = now();
  const say = (decision, r, reason) => {
    note(input, "catch", { r });
    return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: decision, permissionDecisionReason: "Amma: " + reason } };
  };
  let testedHere = false, asked = null;
  for (const { text, after } of cmds) {
    if (TEST.test(text) && after === "&&") testedHere = true;

    const add = gitArgs(text, "add"), commit = gitArgs(text, "commit"), push = gitArgs(text, "push");

    if (add !== null) {
      const all = /(^| )(\.|-A|--all|\*)( |$)/.test(add);
      const secret = add.split(" ").find((a) => SECRET_FILE.test(a)) ||
        (all && lines(git(cwd, "ls-files", "-o", "-m", "--exclude-standard")).find((f) => SECRET_FILE.test(f)));
      if (secret) return say("deny", "env", `${secret} has your passwords in it, and you want to give it to git. Put it in .gitignore first, then add the other files.`);
    }
    if (commit !== null) {
      const secret = lines(git(cwd, "diff", "--cached", "--name-only", "--diff-filter=d")).find((f) => SECRET_FILE.test(f));
      if (secret) return say("deny", "env", `${secret} is about to go into git with your passwords. Run "git rm --cached ${secret}", put it in .gitignore, then commit.`);

      const u = untested(read(), input.session_id);
      if (u.files && !testedHere && !u.warned) {
        const why = u.failed ? "The last test run failed, and" : "No test has passed since then, and";
        return say("deny", "untested", `you changed ${count(u.files, "code file")}. ${why} now you want to commit? Run the tests first. If this project has no tests, check the change another way and tell the user what you checked. Then commit again.`);
      }
    }
    if (asked) continue;
    if ((commit !== null && has(commit, "--no-verify", "n")) || (push !== null && has(push, "--no-verify")))
      asked = ["noverify", "--no-verify skips the checks you set up yourself. Are you sure?"];
    else if (push !== null && (has(push, "--force", "f") || / \+\S/.test(push)))
      asked = ["force", "a force push can delete other people's work, and they will not know. Use --force-with-lease, or say yes if you are sure."];
    else if ((gitArgs(text, "reset") !== null && has(gitArgs(text, "reset"), "--hard")) || (gitArgs(text, "clean") !== null && has(gitArgs(text, "clean"), "--force", "f"))) {
      const n = lines(git(cwd, "status", "--porcelain")).length;
      if (n) asked = ["lost", `${count(n, "file has", "files have")} changes that are not committed. This can throw them away for good. Are you sure?`];
    } else if (/^rm\b/.test(text) && (has(text, "--recursive", "r") || has(text, "--recursive", "R")) && /(^| )(\/|~|~\/|\/\*|~\/\*|\*|\.|\.\/|\.\.|\.\.\/|\$HOME\/?)( |$)/.test(text))
      asked = ["rm", `"${text}" removes everything there, and there is no bin to take it back from. Are you sure?`];
    else if (DEPLOY.test(text)) {
      const h = d.getHours(), friday = d.getDay() === 5 && h >= 16;
      if (h >= 22 || h < 5 || friday)
        asked = ["late", `it is ${friday && h < 22 ? "Friday, " : ""}${clock(d)}. If this breaks, you are the one who gets up. Can it wait until ${friday ? "Monday" : "morning"}?`];
    }
  }
  return asked && say("ask", ...asked);
}

// ---------- after a command or an edit ----------
function after(input) {
  const ti = input.tool_input || {}, failed = input.hook_event_name === "PostToolUseFailure";
  if (input.tool_name !== "Bash") {
    const f = ti.file_path || ti.notebook_path || "";
    if (CODE.test(f)) note(input, "edit", { f });
    return;
  }
  if (ti.run_in_background || input.is_interrupt) return;
  const cmds = commands(ti.command || ""), test = cmds.find((c) => TEST.test(c.text));
  if (!test) return;
  // "npm test | tail" and "npm test || true" hide the result, so read the output too.
  const r = input.tool_response || {}, out = `${r.stdout || ""}\n${r.stderr || ""}`;
  const bad = /\b[1-9]\d* (?:tests? )?(?:failed|failing|failures?)\b|^(?:FAILED|FAIL|not ok)\b|^# fail [1-9]/m.test(out);
  note(input, "test", { ok: !failed && !bad });
}

// ---------- the clock ----------
function sitting(log, end) {
  let start = end;
  for (const e of log.filter((e) => e.k === "prompt" || e.k === "edit" || e.k === "test").sort((a, b) => b.t - a.t)) {
    if (e.t > end) continue;
    if (start - e.t > 20 * MIN) break;
    start = e.t;
  }
  return end - start;
}
function care(input) {
  const log = read(), d = now(), t = +d;
  note(input, "prompt");
  if (process.env.AMMA_QUIET) return;
  const told = (r, gap) => log.some((e) => e.k === "care" && e.r === r && t - e.t < gap);
  const h = d.getHours(), sat = sitting(log, t);
  if (h < 5 && !told("night", 5 * HOUR)) {
    note(input, "care", { r: "night" });
    return { systemMessage: `Amma: it is ${clock(d)}, ${NAME}. Commit it and sleep. The bug will still be here tomorrow.` };
  }
  if (sat >= 3 * HOUR && !told("sat", 90 * MIN)) {
    note(input, "care", { r: "sat" });
    return { systemMessage: `Amma: you have been sitting here for ${span(sat)}. Drink some water, ${NAME}. Did you eat?` };
  }
}

// ---------- the report card ----------
const CAUGHT = {
  untested: "tried to commit untested code",
  env: "nearly gave passwords to git",
  noverify: "wanted to skip the checks",
  force: "reached for a force push",
  lost: "nearly threw away uncommitted work",
  rm: "aimed rm at a whole folder",
  late: "wanted to deploy at a bad hour",
};
function report(cwd) {
  const d = now(), day = new Date(d); day.setHours(d.getHours() < 5 ? -19 : 5, 0, 0, 0); // her day starts at 5 am
  const all = read().filter((e) => e.t >= +day), log = all.filter((e) => e.d === cwd || String(e.d).startsWith(cwd + path.sep));
  const files = new Set(log.filter((e) => e.k === "edit").map((e) => e.f)).size;
  const tests = log.filter((e) => e.k === "test"), pass = tests.filter((e) => e.ok).length;
  const prompts = log.filter((e) => e.k === "prompt"), caught = {};
  log.filter((e) => e.k === "catch").forEach((e) => (caught[e.r] = (caught[e.r] || 0) + 1));
  const total = Object.values(caught).reduce((a, b) => a + b, 0), last = prompts[prompts.length - 1];
  const late = last && new Date(last.t).getHours() < 5;
  const rows = [
    ["Prompts", prompts.length], ["Code files changed", files],
    ["Test runs", tests.length ? `${tests.length} (${pass} passed)` : "none"],
    ["Last prompt", last ? clock(new Date(last.t)) : "none"], ["Amma stepped in", count(total, "time")],
  ];
  const remark = !log.length ? "Nothing today. Good. Rest is also work."
    : caught.env ? "Passwords are not for sharing. Remember that one."
    : files && !tests.length ? `${count(files, "file")} changed and not one test. We will talk.`
    : tests.length && !tests[tests.length - 1].ok ? "Do not leave it broken overnight."
    : late ? "Good work. Bad bedtime."
    : total ? "You listened. That is what matters."
    : files ? "Tested and tidy. I am proud of you." : "A quiet day. Did you eat?";
  const body = [...rows.map(([a, b]) => `${a.padEnd(20)}${b}`), ...Object.entries(caught).map(([r, n]) => `  ${n}x ${CAUGHT[r]}`), "", `Amma says: ${remark}`];
  const title = `AMMA'S REPORT CARD   ${d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`;
  const w = Math.max(title.length, ...body.map((l) => l.length));
  const box = (l) => `│ ${l.padEnd(w)} │`;
  return [`╭${"─".repeat(w + 2)}╮`, box(title), `├${"─".repeat(w + 2)}┤`, ...body.map(box), `╰${"─".repeat(w + 2)}╯`].join("\n");
}

// ---------- start ----------
if (process.argv[2] === "report") console.log(report(process.cwd()));
else if (!process.env.AMMA_OFF) {
  try {
    const input = JSON.parse(fs.readFileSync(0, "utf8"));
    const run = { UserPromptSubmit: care, PreToolUse: before, PostToolUse: after, PostToolUseFailure: after }[input.hook_event_name];
    const out = run && run(input);
    if (out) console.log(JSON.stringify(out));
  } catch (e) {
    if (process.env.AMMA_DEBUG) console.error(e); // a mother's mistake must never stop your work
  }
}
