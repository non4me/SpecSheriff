# The image in which the plugin tests run on Linux. `run.mjs` builds it and starts it with no network. It mounts this
# repository read-only at /src and the clone of the saloon read-only at /specsheriff-saloon. The tests and the release
# under test therefore come from the same working tree as on the machine that runs `run.mjs`.
FROM node:24-bookworm

# The versions of Claude Code and Codex CLI that are installed on the machine that runs `run.mjs`, so that the tests on
# both systems drive the same agents.
ARG CLAUDE_CODE_VERSION
ARG CODEX_VERSION
# The version of Copilot CLI that copilot.json names.
ARG COPILOT_VERSION
# The version of Grok Build that grok.json names, and the SHA-256 checksum of its program for Linux.
ARG GROK_VERSION
ARG GROK_SHA256
# The build of Antigravity CLI that antigravity.json names, and the SHA-512 checksum of the archive that contains its program for Linux.
ARG ANTIGRAVITY_BUILD
ARG ANTIGRAVITY_SHA512
# The versions of OpenCode 1, OpenCode 2, Pi, Gemini CLI and Qwen Code that npm-programs.json names.
ARG OPENCODE_1_VERSION
ARG OPENCODE_2_VERSION
ARG PI_VERSION
ARG GEMINI_CLI_VERSION
ARG QWEN_CODE_VERSION
# The version of the package of pseudo-terminals that this repository's package.json names.
ARG NODE_PTY_VERSION

RUN npm install -g --no-audit --no-fund "@anthropic-ai/claude-code@${CLAUDE_CODE_VERSION}" "@openai/codex@${CODEX_VERSION}" "@github/copilot@${COPILOT_VERSION}"
ENV PLUGIN_TESTS_COPILOT=/usr/local/lib/node_modules/@github/copilot/npm-loader.js

RUN curl -fsSL -o /usr/local/bin/grok "https://x.ai/cli/unified/agent-host-${GROK_VERSION}-linux-x86_64" \
    && echo "${GROK_SHA256}  /usr/local/bin/grok" | sha256sum -c - && chmod 755 /usr/local/bin/grok
ENV PLUGIN_TESTS_GROK=/usr/local/bin/grok

RUN curl -fsSL -o /tmp/agy.tar.gz "https://storage.googleapis.com/antigravity-public/antigravity-cli/${ANTIGRAVITY_BUILD}/linux-x64/cli_linux_x64.tar.gz" \
    && echo "${ANTIGRAVITY_SHA512}  /tmp/agy.tar.gz" | sha512sum -c - \
    && tar -xzf /tmp/agy.tar.gz -C /usr/local/bin antigravity && chmod 755 /usr/local/bin/antigravity && rm /tmp/agy.tar.gz
ENV PLUGIN_TESTS_ANTIGRAVITY=/usr/local/bin/antigravity

# Both versions of OpenCode install a command named `opencode`, so each program has a folder of its own.
RUN for package in "opencode-ai@${OPENCODE_1_VERSION}" "@opencode/cli@${OPENCODE_2_VERSION}" "@earendil-works/pi-coding-agent@${PI_VERSION}" \
      "@google/gemini-cli@${GEMINI_CLI_VERSION}" "@qwen-code/qwen-code@${QWEN_CODE_VERSION}"; do \
      folder="/opt/npm-programs/${package%@*}" && mkdir -p "$folder" \
      && npm install --prefix "$folder" --no-save --no-package-lock --no-audit --no-fund "$package" || exit 1; \
    done && npm cache clean --force
ENV PLUGIN_TESTS_NPM_PROGRAMS=/opt/npm-programs

# The repository's node_modules, mounted with it, holds the binary of the pseudo-terminal package for the system of the
# machine that installed it. Node looks for a package in /node_modules after every node_modules folder above the
# importing file, so the binary for Linux is installed there. npm cannot install into / itself, so the package is
# installed in another folder and its node_modules moved.
RUN mkdir /tmp/pty && cd /tmp/pty \
    && npm install --no-save --no-package-lock --no-audit --no-fund "@lydell/node-pty-linux-$(node -p process.arch)@${NODE_PTY_VERSION}" \
    && mv node_modules /node_modules && cd / && rm -rf /tmp/pty

# The mounted folders belong to another user than the one that runs the tests. Git refuses to work in a repository that
# belongs to another user unless the repository is listed as safe.
RUN git config --system --add safe.directory '*'

# Claude Code refuses to bypass its permission prompts for the root user, and some tests bypass them.
USER node

# The test of the saloon's upgrade installs the saloon's dependencies from npm's cache, with no network. The packages
# that the saloon's lockfile names are put into the cache here.
COPY --chown=node saloon/ /home/node/saloon/
RUN cd /home/node/saloon && npm ci --no-audit --no-fund && cd /home/node && rm -rf saloon

# The test of the update first installs the plugin of the previous release. With no network, npm installs what that plugin
# needs from npm's cache, so the packages that the plugin's lockfile names are put into the cache here.
COPY --chown=node plugin/ /home/node/plugin/
RUN cd /home/node/plugin && npm ci --ignore-scripts --no-audit --no-fund && cd /home/node && rm -rf plugin

WORKDIR /src
