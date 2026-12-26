/**
 * The code that OpenCode 2 loads from the plugin for OpenCode and Pi into its terminal interface, a program separate from the one that runs the agent
 * (s-54zv8kp3kapmcwy). It records the messages that a person types (s-kx8mj6w8zznr3xh). Only this program knows which keys were pressed. The types here
 * describe only what this code uses of what OpenCode 2 passes to it.
 */
import { recordMessage, thisProgram, type Program } from "./shared.ts";

interface Location {
  directory: string;
}

/** What the terminal interface of OpenCode 2 passes to `setup`. */
export interface TerminalContext {
  location?: Location | null;
  renderer: {
    keyInput: { prependListener(event: "keypress", run: (key: { name: string }) => void): unknown };
    /** The field that contains the cursor, if any. */
    currentFocusedRenderable?: { plainText?: string } | null;
  };
  ui: { router: { current(): { type: string; sessionID?: string } } };
  data: {
    location: { default(): Location };
    listen(run: (event: { details: { type: string; data?: unknown } }) => void): unknown;
    session: {
      permission: { list(session: string): unknown[] | undefined };
      form: { list(session: string, location: Location): unknown[] | undefined };
    };
  };
}

/** A message that has arrived in a session. */
interface Enqueued {
  sessionID: string;
  item?: { type: string; payload?: { text?: string } };
}

/** The number of milliseconds after Enter within which a message must arrive to be recorded as typed by a person. */
const DELAY = 1000;

/** The plugin's code as OpenCode 2 loads it into its terminal interface, the program `program`. */
export const terminalPlugin = (program: Program = thisProgram(), now: () => number = Date.now) => ({
  id: "specsheriff.terminal",

  setup({ location, renderer, ui, data }: TerminalContext): void {
    if (!program.terminal) return;
    const at = () => location ?? data.location.default();
    /** When a person last pressed Enter, and whether that key press could send a message. The value is cleared by the next message that arrives in the session shown. */
    let enter: { time: number; sends: boolean } | null = null;
    /** Whether the session shown has neither a permission request nor a form waiting for an answer. */
    const free = () => {
      const session = ui.router.current().sessionID;
      return !session || !(data.session.permission.list(session)?.length || data.session.form.list(session, at())?.length);
    };
    // The listener comes before OpenCode's own, which empties the field when it sends the text.
    renderer.keyInput.prependListener("keypress", ({ name }) => {
      if (name !== "return" && name !== "kpenter") return;
      const text = renderer.currentFocusedRenderable?.plainText?.trim() ?? "";
      enter = { time: now(), sends: text !== "" && !text.startsWith("/") && free() };
    });
    data.listen(({ details }) => {
      if (details.type !== "session.inbox.enqueued") return;
      const { sessionID, item } = details.data as Enqueued;
      if (item?.type !== "user" || ui.router.current().sessionID !== sessionID) return;
      const pressed = enter;
      enter = null;
      if (!pressed?.sends || now() - pressed.time > DELAY) return;
      recordMessage("opencode", sessionID, { author: "person", time: new Date(pressed.time), cwd: at().directory, text: item.payload?.text ?? "" }, program.home);
    });
  },
});

export default terminalPlugin();
