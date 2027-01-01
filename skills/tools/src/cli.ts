#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { AGENT_OPTIONS } from "./agents.ts";
import { approve } from "./approvals.ts";
import { binding, citationsOutside, parentSpecification, untagged } from "./binding.ts";
import { doctor } from "./doctor.ts";
import { exportMarkdown, render } from "./generated.ts";
import { guideText } from "./guide.ts";
import { runHook } from "./hooks/run.ts";
import { init, remove } from "./init.ts";
import { message } from "./message.ts";
import { parseRequest, requestApproval } from "./request-approval.ts";
import { recordAnalysis, refusalsReport } from "./refusals.ts";
import { review, reviewTask } from "./review.ts";
import { reindex, rewriteTests, writeLists } from "./reindex.ts";
import { changeSetting, parseChange, settingsText, type Change } from "./settings.ts";
import { stepText } from "./step.ts";
import { answerAtTerminal, exitPlan } from "./withdraw.ts";
import { show, todos } from "./show.ts";
import { loadConfig, modelFlags, ownerSettings, strictDefault } from "./config.ts";
import { modelOf } from "./model.ts";
import { loadSpecification, type Specification } from "./spec-files.ts";
import { versionRefusals } from "./schema.ts";
import { writeTypes } from "./types.ts";
import { serve } from "./view-server.ts";
import { viewModel } from "./view.ts";
import { NOTICE, recordsDir, startViewer } from "./viewer-life.ts";
import { readAgainstSchema, validate } from "./validate.ts";

const USAGE = `Usage: sheriff <command>

Commands:
  reindex                     give sids, compute locations, rebuild incoming links and headers' indexes,
                              make a draft each node no approval stands for, build the status of
                              sections and headers, write the SpecTag of each test an earlier
                              release read by its bare sid, and write each node's lists of its code
                              and its tests from the SpecTags
  validate                    check the specification on its own
  approve [--withdraw] <sid>  record an owner's approval of a node's wording, or withdraw it
  request-approval <sid>... --decision <file> | --implements <sid> | --replacement
                              ask the independent reviewer to approve nodes on an owner's behalf, in the case
                              of the owner's decision that the file quotes, of a node of the technical appendix
                              that implements the rule, or of a replacement that keeps a node's meaning, and
                              record each approval that the reviewer gives
  show <sid|location> [--outgoing | --incoming]
                              print a node with its links, alone or followed by each node to which it has an
                              outgoing link, or from which it has an incoming link
  todos                       print the deferred work on the nodes, the newest first, each with its node
  json                        print the model of the specification as JSON, which a project's own check or generator reads
  markdown                    write the readable export in markdown to md-version/, where the Views extension is chosen
  map                         write the map to specs/_map/, where the Views extension is chosen
  view [--port <n>]           start the viewer of the specification at http://127.0.0.1:<port>/ in the background,
                              unless it already runs, where the Views or the Domains extension is chosen; it runs as
                              long as the agent's session or the terminal that asked for it runs
  guide [--for <kind>[,<kind>...] | <sid>...]
                              print the guidelines and where the specification stands, only the guidelines that the given
                              kinds of work need, or the nodes with the given sids
  step [<number>]             print what an agent reads before it carries out a step of the task: the step, its rules, the
                              nodes that it takes into account and the names of the other nodes linked with its rules
  types                       write the files that the project's own code generators print from the
                              last approved wording of each node
  binding                     check the specification against the code and the tests, and check the task file
  untagged                    list the system's code and the tests that no SpecTag binds
  citations                   check the sids in the code, the tests and the documents
  commit-message <file>       check a commit's message against the code it changes, and check that a commit that changes the
                              code, or each commit that a merge commit brings in and that changes it, marks a step of
                              the task file as done
  review <file> | --task <last commit> <commit>
                              ask the independent reviewer for its verdict on the commit being made, or on a task whose
                              last commit a push sends, judged by the files of the second commit
  refusals [--record <file>]  print the findings of the reviewer's refusals that have no recorded cause, the recorded causes and
                              how to analyse the findings, or record the result of the analysis, which the file holds as a
                              JSON array
  hook <kind> --agent <name>  judge the edit (before-edit) or the shell command (before-command) that the hook's input on
                              standard input describes, or write what is generated from the nodes and run the checks
                              after an edit or a shell command (after-edit), and answer the harness of the agent named
                              claude, codex, copilot, cursor, grok, antigravity, opencode, pi, gemini
                              or qwen
  settings [<change>]         show the settings that only an owner of the specification changes, or make one change:
                              status approved [--confirm], status draft, strict on, strict off,
                              extension <name> on, extension <name> off; with no terminal attached,
                              extension <name> off takes --answer <question>=<answer> and --defaults
  init [--agent claude|codex|antigravity|opencode|pi|gemini|qwen]
                              set the repository up: the git hooks, the agent's plugin or hooks, settings
  remove                      take out of the repository what init writes, leaving specs/ as it is
  install                     put a copy of the SpecSheriff tools from the npm package on the machine, for the git hooks and
                              for the plugin for OpenCode and Pi; only the npm package can run this command
  doctor [--agent claude|codex|antigravity|opencode|pi|gemini|qwen] [--read | --snapshot]
                              run the checks of the repository's setup; --read has the reader of
                              instruction files for agents read those files, and --snapshot writes the
                              snapshot of the instruction files anew before the checks
  mcp                         run the MCP server, through which an agent prints a node, the nodes linked to it or the
                              guidelines, and runs the checks of validate, binding and citations; from the npm
                              package, it also gives the agent the skills

Options:
  --version  print the version of the SpecSheriff tools
`;

// Windows looks for a program in the current directory, here the project, before it looks on the PATH. This variable turns that
// off for every process that the SpecSheriff tools start, so that no git.exe in a project runs in place of git.
process.env.NoDefaultCurrentDirectoryInExePath = "1";

const root = process.cwd();
const git = (...args: string[]) => spawnSync("git", args, { cwd: root, encoding: "utf8" });

/** The specification as the last commit holds it, or none where there is no commit. */
function lastCommitted(): Specification | undefined {
  return parentSpecification(root) ?? undefined;
}

/** Whether a person who can be asked to choose and to confirm is at a terminal. */
const terminal = () => Boolean(process.stdin.isTTY && process.stdout.isTTY);

async function ask(question: string): Promise<string> {
  const { createInterface } = await import("node:readline/promises");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(question)).trim();
  } finally {
    rl.close();
  }
}

/** Makes one change to the settings and reports it: the exit status is 0 where the change was recorded or nothing needed to change. */
async function applySetting(change: Change, me: string, confirm: boolean, given: Record<string, string> = {}, defaults = false): Promise<number> {
  const askToConfirm = async (found: string[]) => {
    for (const f of found) process.stdout.write(`${f}\n`);
    return /^y(es)?$/i.test(await ask("The checks before an approval found the above. Approve the specification all the same? [y/N] "));
  };
  // At a terminal, the questions that withdrawing the choice of an extension raises and that no command-line argument answers are asked
  // one after another (s-uaxjwt95syhebmw).
  let answers = given;
  if ("extension" in change && !change.chosen && terminal() && !defaults) {
    const plan = exitPlan(root, change.extension);
    if (plan) answers = await answerAtTerminal(plan.questions, given, ask);
  }
  const outcome = await changeSetting(root, change, { me, confirm: confirm || (terminal() ? askToConfirm : false), answers, defaults });
  for (const r of outcome.refused) process.stdout.write(`refused: ${r}\n`);
  if (outcome.unanswered) {
    process.stdout.write("not recorded: no terminal is attached, and the arguments leave a question unanswered. Answer each question with --answer <question>=<answer>, or give --defaults for the default answers. The questions:\n");
    for (const q of outcome.unanswered) process.stdout.write(`${q}\n`);
  }
  if (outcome.report) {
    const { created, deleted, moved, rewritten, nodes } = outcome.report;
    for (const n of nodes) process.stdout.write(`node: ${n}\n`);
    for (const f of created) process.stdout.write(`created: ${f}\n`);
    for (const f of deleted) process.stdout.write(`deleted: ${f}\n`);
    for (const f of moved) process.stdout.write(`moved: ${f}\n`);
    for (const f of rewritten) process.stdout.write(`rewritten: ${f}\n`);
  }
  if (outcome.unconfirmed) {
    if (!terminal()) for (const f of outcome.found) process.stdout.write(`${f}\n`);
    process.stdout.write("not recorded: the checks before an approval found the above, and the approval is recorded only once an owner confirms it, with sheriff settings status approved --confirm where no terminal is attached\n");
  }
  // Where the owner has confirmed an approval in advance with --confirm, the owner is still shown what the checks found (s-qzthyh7yqvfhsa2).
  if (outcome.recorded && confirm) for (const f of outcome.found) process.stdout.write(`${f}\n`);
  if (outcome.note) process.stdout.write(`${outcome.note}\n`);
  if (outcome.recorded) process.stdout.write(`recorded in sheriff.config.json, by ${me}\n`);
  return outcome.recorded || outcome.note ? 0 : 1;
}

/** At a terminal, shows the settings and lets the person who runs the command change them, one at a time. */
async function chooseSettings(me: string): Promise<number> {
  for (;;) {
    const lines = settingsText(root).trim().split("\n");
    const changes: Change[] = lines.map((line) => {
      const [key, value] = line.split(": ");
      if (key === "status") return { status: value === "approved" ? "draft" : "approved" };
      if (key === "strict") return { strict: value !== "on" };
      return { extension: key!.slice("extension ".length), chosen: value !== "chosen" };
    });
    lines.forEach((line, i) => process.stdout.write(`${i + 1}. ${line}\n`));
    const answer = await ask("Enter the number of a setting to change it, or press Enter to finish: ");
    if (!answer) return 0;
    const change = changes[Number(answer) - 1];
    if (!change) process.stdout.write(`no setting has the number ${answer}\n`);
    else await applySetting(change, me, false);
  }
}

/**
 * The commands that read the specification, other than the four named below, have the version of the structure of each file
 * checked at the start of `run`. `sheriff validate`, `sheriff binding`, `sheriff reindex` and `sheriff hook before-edit` make that check
 * themselves (s-w4dgedsxjrq9fdh).
 */
const GATED = new Set(["approve", "request-approval", "markdown", "map", "json", "guide", "types", "commit-message", "review", "init", "settings", "untagged", "citations", "show", "step", "todos", "view"]);

/** Whether the arguments of `sheriff settings` ask it to withdraw the choice of an extension. Withdrawing that choice converts each file that states an earlier version of the structure of a file (s-w4dgedsxjrq9fdh). */
function withdrawing(command: string, args: string[]): boolean {
  if (command !== "settings") return false;
  try {
    const { change } = parseChange(args);
    return "extension" in change && !change.chosen;
  } catch {
    return false;
  }
}

async function run(command: string | undefined, args: string[]): Promise<number> {
  if (command && GATED.has(command)) {
    const versions = versionRefusals(root, { converting: withdrawing(command, args) });
    if (versions.length) {
      process.stderr.write(`sheriff ${command}: a file states a version of the structure other than the one that this release writes, so the command does not run:\n${versions.map((m) => `${m.where}: ${m.message}`).join("\n")}\n`);
      return 1;
    }
  }
  switch (command) {
    case undefined:
      process.stdout.write(USAGE);
      return 0;
    case "--version":
      process.stdout.write(JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version + "\n");
      return 0;
    case "reindex": {
      // The reindex runs before the tests are rewritten, so that it names each merge of a key written twice (s-w5wg69pvvhedsws).
      const report = reindex(root);
      for (const m of report.merged) process.stdout.write(`merged: ${m.file}: "${m.key}" at ${m.path || "/"}, lines ${m.lines.join(", ")}\n`);
      for (const f of report.rewritten) process.stdout.write(`rewritten from the form that an earlier release wrote: ${f}\n`);
      for (const s of report.drafted) process.stdout.write(`made a draft: ${s}\n`);
      for (const f of report.written) process.stdout.write(`written: ${f}\n`);
      for (const s of report.added) process.stdout.write(`added a draft rule, which the SpecSheriff tools read only once it is approved: ${s}\n`);
      for (const f of report.removed) process.stdout.write(`removed the folder into which an earlier release wrote the map: ${f}\n`);
      for (const f of report.notRemoved) process.stdout.write(`could not remove the folder into which an earlier release wrote the map: ${f.path}: ${f.reason}\n`);
      for (const f of report.removedJournal) process.stdout.write(`removed, since the approvals that an earlier release kept apart from the nodes are now in the nodes: ${f}\n`);
      for (const f of await rewriteTests(root)) process.stdout.write(`rewritten: ${f}\n`);
      for (const f of await writeLists(root)) process.stdout.write(`written: ${f}\n`);
      return 0;
    }
    case "validate": {
      const findings = validate(root, { before: lastCommitted(), strict: args.includes("--strict") });
      for (const f of findings) process.stdout.write(`${f.where}: ${f.reported ? "reported: " : ""}${f.message}\n`);
      if (!findings.some((f) => !f.reported)) return 0;
      // Exit status 3: the check for a key written more than once or the validation against the schema failed, so the pre-commit hook
      // runs neither `sheriff binding` nor `sheriff citations` (s-npnmwyt6s3gypwe).
      return readAgainstSchema(root).findings.length ? 3 : 1;
    }
    case "approve": {
      const withdraw = args[0] === "--withdraw";
      const sids = withdraw ? args.slice(1) : args;
      const me = git("config", "user.email").stdout.trim();
      if (!me) throw new Error("git names no email for whoever approves: set it with git config user.email");
      if (!sids.length) throw new Error("name the sid of every node to approve");
      approve(root, sids, { me, withdraw });
      // A changed status is a change to the specification, after which the status of each section and header is derived again.
      reindex(root);
      return 0;
    }
    case "request-approval": {
      const { sids, request } = parseRequest(args);
      const me = git("config", "user.email").stdout.trim();
      const outcomes = requestApproval(root, sids, request, { me, notice: (m) => process.stderr.write(m) });
      for (const o of outcomes) {
        const said = o.already ? "an owner's own approval of its current wording is already in force" : o.approved ? `approved by the independent reviewer on behalf of ${me}` : `not approved: ${o.reasons.join("; ")}`;
        process.stdout.write(`${o.sid}: ${said}\n`);
      }
      return outcomes.every((o) => o.approved) ? 0 : 1;
    }
    case "markdown":
      for (const path of exportMarkdown(root)) process.stdout.write(`written: ${path}\n`);
      return 0;
    case "map":
      process.stdout.write(`written: ${render(root)}\n`);
      return 0;
    case "json":
      const spec = loadSpecification(root);
      process.stdout.write(JSON.stringify(modelOf(spec, modelFlags(root, loadConfig(root), spec)), null, 2) + "\n");
      return 0;
    case "guide":
      process.stdout.write(guideText(root, loadSpecification(root), ownerSettings(loadConfig(root), strictDefault(root)), args));
      return 0;
    case "step":
      process.stdout.write(stepText(root, loadSpecification(root), args[0]));
      return 0;
    case "types": {
      const report = writeTypes(root);
      for (const line of report.said) process.stderr.write(`${line}\n`);
      for (const f of report.refusals) process.stdout.write(`${f.where}: ${f.message}\n`);
      for (const sid of report.waiting) process.stdout.write(`${sid}: a draft rule that lists a project's own generator, which sheriff types runs only once the rule is approved\n`);
      for (const sid of report.named) process.stdout.write(`${sid}: its last approved wording is found neither in the files nor on the current branch\n`);
      for (const path of report.written) process.stdout.write(`written: ${path}\n`);
      return report.refusals.length ? 1 : 0;
    }
    case "binding": {
      const findings = await binding(root);
      for (const f of findings) process.stdout.write(`${f.where}: ${f.reported ? "reported: " : ""}${f.message}\n`);
      return findings.some((f) => !f.reported) ? 1 : 0;
    }
    case "commit-message":
    case "review": {
      const [file, last, judged] = args;
      const ofTask = command === "review" && file === "--task";
      if (!file || (ofTask && !judged)) {
        throw new Error(`name the file that contains the commit's message${command === "review" ? ", or, after --task, the last commit of a task and the commit whose files the reviewer judges" : ""}`);
      }
      const notice = (m: string) => process.stderr.write(m);
      const text = ofTask ? "" : readFileSync(file, "utf8");
      const findings = ofTask ? await reviewTask(root, last!, judged!, { notice }) : command === "review" ? await review(root, text, { notice }) : await message(root, text, { env: process.env });
      // A warning, such as a finding about a comment, does not cause the commit to be refused (s-68ds99w8wd67aae).
      for (const f of findings) process.stdout.write(`${f.where}: ${f.reported ? "reported: " : ""}${f.message}\n`);
      return findings.some((f) => !f.reported) ? 1 : 0;
    }
    case "refusals": {
      if (!args.length) {
        process.stdout.write(refusalsReport(root));
        return 0;
      }
      if (args.length !== 2 || args[0] !== "--record") throw new Error("the only option is --record <file>, the file that holds the result of the analysis");
      const { problems, recorded } = recordAnalysis(root, readFileSync(args[1]!, "utf8"));
      for (const p of problems) process.stdout.write(`${p}\n`);
      if (problems.length) process.stdout.write("nothing was recorded\n");
      for (const r of recorded) process.stdout.write(`recorded under cause ${r.number}: ${r.cause}\n`);
      return problems.length ? 1 : 0;
    }
    case "hook": {
      const [kind, option, agent, ...rest] = args;
      if ((option !== undefined && option !== "--agent") || rest.length) throw new Error("the only option is --agent claude, --agent codex, --agent copilot, --agent cursor, --agent grok, --agent antigravity, --agent opencode, --agent pi, --agent gemini or --agent qwen");
      const answer = await runHook(kind ?? "", option ? agent : undefined, () => readFileSync(0, "utf8"), process.cwd());
      process.stdout.write(answer.stdout);
      process.stderr.write(answer.stderr);
      return answer.code;
    }
    case "init": {
      if (args.length && (args[0] !== "--agent" || args.length !== 2)) throw new Error(`the only option is ${AGENT_OPTIONS.slice(0, -1).join(", ")} or ${AGENT_OPTIONS.at(-1)}`);
      const report = init(root, args[1]);
      for (const p of report.written) process.stdout.write(`written: ${p}\n`);
      for (const p of report.replaced) process.stdout.write(`replaced: ${p}, which an earlier release of sheriff init wrote\n`);
      for (const p of report.left) process.stdout.write(`left as it is: ${p} differs from what init would write\n`);
      for (const n of report.notes) process.stdout.write(`${n}\n`);
      return 0;
    }
    case "doctor":
      return doctor(root, args, { out: (t) => process.stdout.write(t), err: (t) => process.stderr.write(t) });
    case "remove": {
      const report = remove(root);
      for (const p of report.removed) process.stdout.write(`removed: ${p}\n`);
      for (const p of report.left) process.stdout.write(`left as it is: ${p}\n`);
      for (const n of report.notes) process.stdout.write(`${n}\n`);
      return 0;
    }
    case "settings": {
      const me = git("config", "user.email").stdout.trim();
      if (!args.length) {
        if (terminal()) return chooseSettings(me);
        process.stdout.write(settingsText(root));
        return 0;
      }
      let parsed: ReturnType<typeof parseChange>;
      try {
        parsed = parseChange(args);
      } catch (error) {
        process.stderr.write(`${(error as Error).message}\n`);
        return 2;
      }
      return applySetting(parsed.change, me, parsed.confirm, parsed.answers, parsed.defaults);
    }
    case "untagged":
      for (const line of await untagged(root)) process.stdout.write(`${line}\n`);
      return 0;
    case "citations": {
      const findings = await citationsOutside(root);
      for (const f of findings) process.stdout.write(`${f.where}: ${f.message}\n`);
      return findings.length ? 1 : 0;
    }
    case "show": {
      const [outgoing, incoming] = [args.includes("--outgoing"), args.includes("--incoming")];
      if (outgoing && incoming) throw new Error("give either --outgoing or --incoming, not both");
      const key = args.find((a) => a !== "--outgoing" && a !== "--incoming");
      if (!key) throw new Error("name a node by its sid or its location");
      process.stdout.write(show(loadSpecification(root), key, outgoing ? "outgoing" : incoming ? "incoming" : undefined));
      return 0;
    }
    case "install":
      // The program of the npm package carries this command out itself and never passes it on (npm.ts).
      process.stderr.write("sheriff install has changed nothing: only the npm package specsheriff can run it, as npx specsheriff install does\n");
      return 2;
    case "mcp": {
      // Imported only here, so that no other command, a hook's included, spends the time that it takes to load the MCP SDK.
      const { serveMcp } = await import("./mcp.ts");
      await serveMcp();
      return 0;
    }
    case "todos":
      process.stdout.write(todos(loadSpecification(root)));
      return 0;
    case "view": {
      const at = args.indexOf("--port");
      const port = at >= 0 ? Number(args[at + 1]) : undefined;
      if (port !== undefined && !(Number.isInteger(port) && port > 0 && port < 65536)) throw new Error(`--port needs a port number, not ${args[at + 1] ?? "nothing"}`);
      // The `sheriff view` process, which a `sheriff view` command starts in the background on the port it chose (s-wyy7j3cmte47wag).
      const serving = process.env.SPECSHERIFF_VIEW_SERVE;
      if (serving) {
        const viewer = await serve(root, { port: Number(serving), records: recordsDir(root) });
        await viewer.closed;
        return 0;
      }
      // The first reading of the specification refuses a project that has chosen neither the Views nor the Domains extension.
      viewModel(root);
      process.stdout.write(`Specification viewer: ${await startViewer(root, process.argv[1]!, { port })}\n`);
      if (!loadConfig(root).viewerAutostart) process.stdout.write(`${NOTICE}\n`);
      return 0;
    }
    default:
      process.stderr.write(`sheriff: unknown command: ${command}\n\n${USAGE}`);
      return 2;
  }
}

// A reader that stops early, as `| head` does, is not a failure of the command.
process.stdout.on("error", (error: NodeJS.ErrnoException) => (error.code === "EPIPE" ? process.exit(0) : (process.exitCode = 1)));

const [command, ...args] = process.argv.slice(2);
try {
  process.exitCode = await run(command, args);
} catch (error) {
  process.stderr.write(`sheriff ${command}: ${(error as Error).message}\n`);
  process.exitCode = 1;
}
