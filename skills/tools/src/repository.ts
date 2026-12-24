// How the SpecSheriff tools find the root of a git repository without running git.
import { existsSync, lstatSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

/** The path to which `path` leads once every symbolic link and junction in it is followed. Where nothing exists at `path`, its absolute path. */
export function real(path: string): string {
  try {
    return realpathSync.native(path);
  } catch {
    return resolve(path);
  }
}

/** Whether the folder `at` is the folder `parent` or is inside it. */
export function within(at: string, parent: string): boolean {
  const path = relative(real(parent), real(at));
  return path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

/**
 * The root of the git repository that contains `folder`, written with forward slashes, or null where no repository contains it. git itself is
 * not run here: `.git`, or a file in it, can name another machine, and on Windows git would access that machine.
 */
export function repositoryRoot(folder: string): string | null {
  if (!existsSync(folder)) return null;
  // On Windows, following a drive letter can lead to a path that names a machine. A command cannot run in such a path in every shell.
  const followed = real(folder);
  let at = process.platform === "win32" && !/^[a-z]:/i.test(followed) ? resolve(folder) : followed;
  while (!lstatSync(join(at, ".git"), { throwIfNoEntry: false })) {
    if (dirname(at) === at) return null;
    at = dirname(at);
  }
  return at.split(sep).join("/");
}
