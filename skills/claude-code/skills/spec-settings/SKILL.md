---
name: spec-settings
description: Showing and changing the settings that only an owner of the specification changes — its approval status, its strict flag and the extensions of the guidelines that the project has chosen. Use when an owner wants to approve the specification or return it to draft status, turn the strict flag on or off, or choose or drop an extension.
---

# spec-settings

`sheriff` here is the command of the SpecSheriff tools installed in this plugin's root:
`node "${CLAUDE_PLUGIN_ROOT}/hooks/sheriff.mjs"`.

If the path in that command begins with `$`, your harness has not filled it in. In that case, put the path
to the plugin's root in place of `$`, the braces after it and the name inside them. Do the same in every
other command of this skill, and change nothing else in the commands. Derive that path from the path of
this file, `<plugin>/skills/<skill>/SKILL.md`, in which `<plugin>` is the plugin's root.

1. Run `sheriff settings` at the root of the repository with no arguments, and show the user in the
   chat what it prints. It prints the approval status, the `strict` flag and each extension that the
   plugin delivers. It also prints each chosen extension that the plugin no longer delivers, if the
   command can still withdraw the choice of that extension.
2. Ask the user in which of these two ways they want to change the settings:
   - by running `sheriff settings` in a separate terminal window, where the command itself asks the
     user about each change. Offer this only where you can open such a window on the
     graphical desktop of the machine that runs this session: on Windows, on macOS, or on Linux with
     `DISPLAY` or `WAYLAND_DISPLAY` set;
   - through questions in the chat.
3. If the user chose questions in the chat, ask which change the user wants, and run
   `sheriff settings` with the arguments for that change: `status approved`, `status draft`,
   `strict on`, `strict off`, `extension <name> on` or `extension <name> off`. Show what it prints.
   If the checks that run before the specification is approved find problems, show what they found, and run
   `sheriff settings status approved --confirm` only when the user tells you to.

   To withdraw the choice of an extension, follow these steps:
   1. Run `sheriff settings extension <name> off` with no `--answer` or `--defaults` argument. Where
      the command has no questions to ask, this run withdraws the choice. Show the user what it reports.
   2. Otherwise, the command changes nothing and prints the questions. Show the user each question
      together with the uses of the extension that the question covers and the question's default answer.
   3. Ask the user each question in turn.
   4. Run `sheriff settings extension <name> off` again, with an `--answer <question>=<answer>` argument
      for each question, and show the user what it reports.
4. If the user chose the terminal window, run `sheriff settings` with no arguments again
   once the window closes, and report how the settings differ from those shown in step 1.
