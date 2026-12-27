/** Returns the plugin that `file` in the copy exports. Before that, installs the SpecSheriff tools if the copy of them is missing or its version is too low. */
async function load(file) {
  const node = /^v(\d[\d.]*)/.exec(await run("node --version", 30).catch(() => ""))?.[1];
  if (!node || lower(node, NODE)) {
    const found = node ? `the version of the Node.js on the PATH is ${node}` : "there is no Node.js on the PATH";
    throw new Error(`the SpecSheriff tools need Node.js ${NODE} or later, and ${found}. Node.js can be downloaded from https://nodejs.org/en/download`);
  }
  if (!upToDate()) await run(`npx -y --fetch-retries=0 specsheriff@${TOOLS} install`, 120);
  return (await import(pathToFileURL(join(copy, "plugin", file)).href)).default;
}

/** Why an edit or a shell command is refused when the plugin could not be loaded. */
const refusal = (harness, error) =>
  `SpecSheriff refuses every edit and every shell command, because its plugin could not be loaded: ${error.message}\n` +
  `Tell the user why, and ask the user to start ${harness} again once the problem is fixed.`;
