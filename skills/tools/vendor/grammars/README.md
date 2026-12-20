# Grammars kept in the repository

The SpecSheriff tools compare the syntax trees of two versions of a file that is bound as a whole (§s-u6mj5yv8ngnz79v).
They parse a file in YAML, CSS or Bash with a grammar kept here as a WebAssembly file. The agent's hook that runs before a
shell command parses the command with the grammar of Bash or of PowerShell kept here (§s-wmzzwuqkjwdjx7m). `scripts/copy-assets.mjs`
compresses these files with Brotli and writes them to the package's `grammars/`. It compresses the grammars that npm
installs in the same way and writes them there too.

These grammars are kept here because npm cannot install them alongside the other grammars. Their npm packages compile native code
when they are installed. The npm package of the YAML grammar also declares a version of `tree-sitter` that conflicts
with the version that the other grammars declare. The SpecSheriff tools read only the WebAssembly files, through
`web-tree-sitter`.

| File | Source | Version | Licence |
|------|--------|---------|---------|
| `tree-sitter-yaml.wasm` | the npm package `@tree-sitter-grammars/tree-sitter-yaml` | 0.7.1 | MIT, `LICENSE-tree-sitter-yaml` |
| `tree-sitter-css.wasm` | the npm package `tree-sitter-css` | 0.25.0 | MIT, `LICENSE-tree-sitter-css` |
| `tree-sitter-bash.wasm` | the npm package `tree-sitter-bash` | 0.25.1 | MIT, `LICENSE-tree-sitter-bash` |
| `tree-sitter-powershell.wasm` | the npm package `tree-sitter-powershell` | 0.26.6 | MIT, `LICENSE-tree-sitter-powershell` |

The WebAssembly files of the YAML, CSS, Bash and PowerShell grammars are copied unchanged from their npm packages.
