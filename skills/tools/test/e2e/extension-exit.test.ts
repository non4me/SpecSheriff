import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { file, node, OWNER, sid, taking } from "../fixture.ts";

const CLI = fileURLToPath(new URL("../../src/cli.ts", import.meta.url));
const sheriff = (root: string, ...args: string[]) => spawnSync(process.execPath, [CLI, ...args], { cwd: root, encoding: "utf8" });
const git = (root: string, ...args: string[]) => spawnSync("git", args, { cwd: root, encoding: "utf8" });

test("@spec s-3vae4cvszzyq6xt in a project that chose the Domains extension, sheriff settings withdraws the choice with the default answers, and the converted specification passes sheriff reindex, sheriff validate and sheriff binding", () => {
  const root = taking({
    "sheriff.config.json": { code: [], tests: [], extensions: [{ name: "domains", chosen: true, by: OWNER }] },
    "specs/orders/00-orders.json": file("orders", "00-orders", node("orders", { kind: "header", level: "core", sections: [], text: "Takes orders.", children: [
      node("intake", { kind: "section", text: "Intake.", children: [node("take")] }),
      node("glossary", { kind: "section", text: "Words.", children: [node("Order", { kind: "term", title: "Order", text: "A request to buy." })] }),
    ] })),
    "specs/billing/00-billing.json": file("billing", "00-billing", node("billing", { kind: "header", level: "core", sections: [], text: "Bills.", refs: [{ type: "consumes", to: sid("intake") }], children: [
      node("charging", { kind: "section", text: "Charging.", children: [node("charge", { text: `Charges each order that §${sid("take")} takes.`, refs: [{ type: "cites", to: sid("take") }] })] }),
    ] })),
    "specs/tech/orders.json": file("tech", "orders", node("orders tech", { kind: "section", title: "orders", text: "How orders are built.", children: [
      node("take built", { refs: [{ type: "implements", to: sid("take") }] }),
    ] })),
  });
  git(root, "init", "-q");
  git(root, "config", "user.email", OWNER);
  git(root, "config", "user.name", "Owner");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "a project that chose the Domains extension");

  const done = sheriff(root, "settings", "extension", "domains", "off", "--defaults");
  assert.equal(done.status, 0, done.stdout + done.stderr);
  const lines = done.stdout.split("\n");
  for (const line of [
    "moved: specs/orders/00-orders.json -> specs/base/orders.json",
    "moved: specs/billing/00-billing.json -> specs/base/billing.json",
    "moved: specs/tech/orders.json -> specs/tech/base.json",
    "created: specs/contracts/terms.json",
  ]) assert.ok(lines.includes(line), `${line}: ${done.stdout}`);
  for (const command of ["reindex", "validate", "binding"]) {
    const run = sheriff(root, command);
    assert.equal(run.status, 0, `${command}: ${run.stdout}${run.stderr}`);
  }
});
