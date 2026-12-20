#!/bin/sh
# Compares the version of Node.js on the PATH with the version that the engines field of the package.json beside this script
# names, and prints what the agent is to tell the user where that Node.js is missing or older (s-3pn9jcjwsuhs649). Where it is
# missing, the script prints the command that installs the latest LTS release of Node.js on this machine, for the user to run
# in a terminal of their own, and what that command changes (s-stpqhcxcs6svsvk). It prints nothing where that Node.js is of
# that version or a later one. It installs nothing.
download=https://nodejs.org/en/download
nvm_release=v0.42.0
nvm_url=https://raw.githubusercontent.com/nvm-sh/nvm/$nvm_release/install.sh
nvm_sha256=0c41bdc6d7fb9aa87d07a6e2dbac8584bc0ef76d59a2bfab625a83fe36917b80

# Whether the version $1 is higher than the version $2, the two compared as semantic versions, number by number.
newer() {
  a=$1 b=$2
  while [ -n "$a$b" ]; do
    x=${a%%.*} y=${b%%.*}
    x=${x%%[!0-9]*} y=${y%%[!0-9]*}
    [ "${x:-0}" -gt "${y:-0}" ] && return 0
    [ "${x:-0}" -lt "${y:-0}" ] && return 1
    case $a in *.*) a=${a#*.} ;; *) a= ;; esac
    case $b in *.*) b=${b#*.} ;; *) b= ;; esac
  done
  return 1
}

need=$(sed -n 's/.*"node": *">=\([0-9][0-9.]*\).*/\1/p' "$(dirname "$0")/package.json")
if command -v node >/dev/null 2>&1; then
  have=$(node -p process.versions.node 2>/dev/null)
  newer "$need" "$have" || exit 0
  echo "SpecSheriff: the SpecSheriff tools cannot run on this machine: they need Node.js $need or later, and this machine runs Node.js ${have:-of a version that it does not report}. Tell the user so, naming both versions. Give no command that installs Node.js: the user's other projects may need the Node.js that this machine runs."
  exit 1
fi

case $(uname -s) in
  MINGW* | MSYS* | CYGWIN*) system=Windows ;;
  Darwin) system=macOS ;;
  Linux) system=Linux ;;
  *) system=$(uname -s) ;;
esac
shell=$(basename "${SHELL:-}")
case $shell in
  zsh) profile=$HOME/.zshrc ;;
  bash) if [ "$system" = macOS ]; then profile=$HOME/.bash_profile; else profile=$HOME/.bashrc; fi ;;
  *) profile= ;;
esac
# The nvm that the command uses: the one that NVM_DIR names, or the one in the user's home directory.
if [ -n "${NVM_DIR:-}" ] && [ -s "$NVM_DIR/nvm.sh" ]; then nvm_dir=$NVM_DIR; else nvm_dir=$HOME/.nvm; fi

# The command that installs Node.js on this machine and what it changes, or, where there is no such command, why.
command= changes= why=
case $system in
  Windows)
    # Windows installs winget as an app whose alias the agent's shell may not find, though the user's own terminal does.
    app=$(printf %s "${LOCALAPPDATA:-}" | tr '\\' /)/Microsoft/WindowsApps/winget.exe
    if command -v winget >/dev/null 2>&1 || { [ -n "${LOCALAPPDATA:-}" ] && [ -e "$app" ]; }; then
      command="winget install --id OpenJS.NodeJS.LTS --exact --source winget --scope machine --accept-package-agreements --accept-source-agreements"
      changes="winget installs its package OpenJS.NodeJS.LTS for every user of this machine, once the user has granted administrator privileges when Windows asks for them. The package puts Node.js into the Program Files folder and adds that folder to the PATH of every user."
    else
      why="winget is neither on the PATH nor in $app."
    fi ;;
  macOS | Linux)
    if [ -z "$profile" ]; then
      why="the user's shell is ${shell:-unknown}, and such a command is given only for zsh and bash."
    elif [ -s "$nvm_dir/nvm.sh" ]; then
      command=". \"$nvm_dir/nvm.sh\" && nvm install --lts"
      changes="the nvm in $nvm_dir installs the latest LTS release of Node.js into $nvm_dir/versions/node, for this user only."
    else
      if [ "$system" = macOS ]; then sum="shasum -a 256 -c"; else sum="sha256sum -c"; fi
      # A directory that mktemp creates in the user's own terminal, which only the user can write to. In a shared temporary
      # directory, another user could replace the install script after its checksum is verified and before it runs.
      script="\$nvm_tmp/nvm-install-$nvm_release.sh"
      command="mkdir -p \"$nvm_dir\" && nvm_tmp=\$(mktemp -d) && curl -fsSL -o \"$script\" $nvm_url && echo \"$nvm_sha256  $script\" | $sum && touch \"$profile\" && PROFILE=\"$profile\" NVM_DIR=\"$nvm_dir\" bash \"$script\" && . \"$nvm_dir/nvm.sh\" && nvm install --lts"
      changes="nvm $nvm_release is installed into $nvm_dir, once the SHA-256 checksum of its install script has been verified. nvm's install script adds the lines that load nvm to $profile, which the command creates where it is missing. nvm then installs the latest LTS release of Node.js into $nvm_dir/versions/node, for this user only."
    fi ;;
  *) why="such a command is given only for Windows, macOS and Linux, and this machine runs $system." ;;
esac

if [ -n "$command" ]; then
  echo "SpecSheriff: Node.js is missing, so the SpecSheriff tools cannot run on this machine until Node.js is installed. Tell the user so, and give the user this command, which installs the latest LTS release of Node.js, to run in a terminal of their own:"
  echo "$command"
  echo "What the command changes on this machine: $changes"
  echo "Tell the user what the command changes. Do not run the command yourself. Tell the user to start the agent again from a new terminal once the command has finished, so that the agent's hooks find Node.js."
else
  echo "SpecSheriff: Node.js is missing, so the SpecSheriff tools cannot run on this machine until Node.js is installed. No command that installs Node.js can be given for this machine: $why Tell the user so and why, and give the user the address of the Node.js download page: $download"
fi
exit 1
