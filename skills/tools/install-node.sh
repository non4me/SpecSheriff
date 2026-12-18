#!/bin/sh
# Installs the latest LTS release of Node.js for the SpecSheriff tools (s-stpqhcxcs6svsvk): on Windows with winget, for every
# user of the machine; on macOS and Linux with nvm, for the user who runs this script. Where Node.js is already on the PATH,
# it installs nothing.
#
# With --check, it installs nothing. It compares the version of Node.js on the PATH with the version that the engines field
# of the package.json beside this script names, and prints what the agent is to tell the user where that Node.js is missing
# or older (s-3pn9jcjwsuhs649). It prints nothing where that Node.js is of that version or a later one.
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
# The nvm that this script uses: the one that NVM_DIR names, or the one in the user's home directory.
if [ -n "${NVM_DIR:-}" ] && [ -s "$NVM_DIR/nvm.sh" ]; then nvm_dir=$NVM_DIR; else nvm_dir=$HOME/.nvm; fi

# What the installation changes on this machine.
changes() {
  case $system in
    Windows) echo "winget installs its package OpenJS.NodeJS.LTS for every user of this machine, once the user has granted administrator privileges when Windows asks for them. The package puts Node.js into the Program Files folder and adds that folder to the PATH of every user." ;;
    macOS | Linux)
      if [ -z "$profile" ]; then
        echo "nothing: the user's shell is ${shell:-unknown}, and this script installs Node.js only for zsh and bash, so it gives the address of the Node.js download page instead."
      elif [ -s "$nvm_dir/nvm.sh" ]; then
        echo "the nvm in $nvm_dir installs the latest LTS release of Node.js into $nvm_dir/versions/node, for this user only."
      else
        echo "nvm $nvm_release is installed into $nvm_dir, nvm's install script adds the lines that load nvm to $profile, creating that file where it is missing, and nvm installs the latest LTS release of Node.js into $nvm_dir/versions/node, for this user only."
      fi ;;
    *) echo "nothing: this script cannot install Node.js on $system, so it gives the address of the Node.js download page instead." ;;
  esac
}

if [ "${1:-}" = --check ]; then
  need=$(sed -n 's/.*"node": *">=\([0-9][0-9.]*\).*/\1/p' "$(dirname "$0")/package.json")
  if ! command -v node >/dev/null 2>&1; then
    echo "SpecSheriff: Node.js is missing, so the SpecSheriff tools cannot run on this machine until Node.js is installed. Tell the user so, and offer to install the latest LTS release of Node.js with this command: sh \"$0\""
    echo "What the installation changes on this machine: $(changes)"
    echo "When you make the offer, tell the user what the installation changes. Run the command only after the user agrees. Where the command prints the version of the Node.js that it installed, tell the user to start the agent again from a new terminal, so that the agent's hooks find Node.js. Where the command says that it could not install Node.js, or that the Node.js it installed does not run, tell the user what the script said."
    exit 1
  fi
  have=$(node -p process.versions.node 2>/dev/null)
  if newer "$need" "$have"; then
    echo "SpecSheriff: the SpecSheriff tools cannot run on this machine: they need Node.js $need or later, and this machine runs Node.js ${have:-of a version that it does not report}. Tell the user so, naming both versions. Offer no installation: the user's other projects may need the Node.js that this machine runs."
    exit 1
  fi
  exit 0
fi

# Says why this script cannot install Node.js, gives the address of the download page, and stops.
fail() {
  echo "$1 Install Node.js from its download page instead: $download"
  exit 1
}

if command -v node >/dev/null 2>&1; then
  echo "Node.js $(node -p process.versions.node 2>/dev/null) is already on the PATH, so this script installs nothing."
  exit 0
fi

tmp=$(mktemp -d) || fail "This script could not create a temporary directory."
trap 'rm -rf "$tmp"' EXIT

# Runs the Node.js that this script installed, at $1, and prints its version, or says why that Node.js does not run.
report() {
  if version=$("$1" -p process.versions.node 2>"$tmp/error"); then
    echo "Installed Node.js $version: $1"
    echo "Start the agent again from a new terminal, so that its hooks find Node.js on the PATH."
    exit 0
  fi
  echo "The Node.js that this script installed, $1, does not run: $(cat "$tmp/error")"
  echo "Where that message names a shared library, a system library that Node.js needs is missing from this machine: install that library with the system's package manager, then start the agent again from a new terminal."
  exit 1
}

case $system in
  Windows)
    # Windows installs winget as an app whose alias can be missing from the PATH of a shell.
    winget=$(command -v winget 2>/dev/null)
    app=$(printf %s "${LOCALAPPDATA:-}" | tr '\\' /)/Microsoft/WindowsApps/winget.exe
    [ -n "$winget" ] || { [ -n "${LOCALAPPDATA:-}" ] && [ -f "$app" ] && winget=$app; }
    [ -n "$winget" ] || fail "winget is neither on the PATH nor in $app, so this script cannot install Node.js on this Windows machine."
    echo "Installing the winget package OpenJS.NodeJS.LTS for every user of this machine. Windows asks for administrator privileges."
    "$winget" install --id OpenJS.NodeJS.LTS --exact --source winget --scope machine --accept-package-agreements --accept-source-agreements
    status=$?
    dir=$(printf %s "${PROGRAMFILES:-C:/Program Files}" | tr '\\' /)/nodejs
    for node in "$dir/node.exe" "$dir/node"; do
      [ -f "$node" ] && report "$node"
    done
    fail "winget could not install the package OpenJS.NodeJS.LTS: it exited with $status, and $dir contains no node.exe."
    ;;
  macOS | Linux)
    [ -n "$profile" ] || fail "The user's shell is ${shell:-unknown}, and this script installs Node.js only for zsh and bash."
    if [ ! -s "$nvm_dir/nvm.sh" ]; then
      command -v curl >/dev/null 2>&1 || fail "curl is not on the PATH, so this script cannot download nvm's install script."
      curl -fsSL -o "$tmp/install.sh" "$nvm_url" || fail "curl could not download nvm's install script from $nvm_url."
      if command -v sha256sum >/dev/null 2>&1; then sum=$(sha256sum "$tmp/install.sh" | cut -c1-64); else sum=$(shasum -a 256 "$tmp/install.sh" | cut -c1-64); fi
      [ "$sum" = "$nvm_sha256" ] || fail "The SHA-256 checksum of nvm's install script from $nvm_url is $sum, not $nvm_sha256, so this script does not run it."
      # nvm's install script adds nvm to the file that PROFILE names only where that file exists.
      [ -f "$profile" ] || : > "$profile" || fail "This script could not create $profile."
      mkdir -p "$nvm_dir" || fail "This script could not create $nvm_dir."
      PROFILE=$profile NVM_DIR=$nvm_dir bash "$tmp/install.sh" || fail "nvm's install script failed."
    fi
    # Sourcing nvm.sh can return a failure status even where it defines nvm, so only the call to nvm is tested.
    node=$(NVM_DIR=$nvm_dir bash -c '. "$NVM_DIR/nvm.sh"; nvm install --lts >&2 && nvm which current') || fail "nvm could not install the latest LTS release of Node.js."
    report "$node"
    ;;
  *) fail "This script cannot install Node.js on $system." ;;
esac
