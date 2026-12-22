import child_process from "node:child_process";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";

/** One call to a function of node:fs or of node:child_process: the function's name, and every string that was passed to it. */
export interface SystemCall {
  name: string;
  strings: string[];
}

/** Runs `body`. Returns what `body` returned, and the calls to node:fs and to node:child_process that were made while it ran. */
export async function recordingSystemCalls<T>(body: () => T | Promise<T>): Promise<{ result: T; calls: SystemCall[] }> {
  const calls: SystemCall[] = [];
  const restore: Array<() => void> = [];
  const record = (holder: Record<string, any>, name: string) => {
    const original = holder[name];
    const recorder = function (this: unknown, ...args: unknown[]) {
      calls.push({ name, strings: args.flat().filter((arg) => typeof arg === "string") });
      return original.apply(this, args);
    };
    holder[name] = Object.assign(recorder, original);
    // realpathSync has a function of its own, realpathSync.native, which is recorded too.
    if (original.native) record(holder[name], "native");
    restore.push(() => (holder[name] = original));
  };
  for (const module of [fs, child_process] as Array<Record<string, any>>) {
    // A name that begins with a capital letter is that of a class.
    for (const name of Object.keys(module)) if (typeof module[name] === "function" && /^[a-z]/.test(name)) record(module, name);
  }
  syncBuiltinESMExports();
  try {
    return { result: await body(), calls };
  } finally {
    for (const undo of restore) undo();
    syncBuiltinESMExports();
  }
}
