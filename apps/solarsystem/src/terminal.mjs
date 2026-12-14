// Line editing for the in-model terminal (issue #27).
//
// An xterm.js terminal (or any object with `write`) feeds keys and pasted text here; a completed
// line is run through `execute` (the controller in commands.mjs), in the page. There is no
// network connection: nothing typed here leaves the browser.

export const BANNER = "Macrocosmos 2021: Astra 1.1 (partial implementation)\r\ncommand *> ";
export const PROMPT = "\r\n*> ";

/**
 * @param {{ write(text: string): void }} term  output side (xterm Terminal)
 * @param {(command: string) => string|Promise<string>} execute  runs a command, returns the text to
 *        print, or a Promise of it (the prompt is printed when it settles)
 */
export function createTerminalSession(term, execute) {
    let line = "";
    const entries = [];

    function submit() {
        if (!line) return;
        const command = line;
        line = "";
        entries.push(command);
        const response = execute(command);
        // `load xyz` answers once the chosen file has been read: a Promise of the text.
        if (response && typeof response.then === "function") {
            response.then(function (text) {
                if (text) term.write(text);
                term.write(PROMPT + line);
            }, function (err) {
                term.write("\r\n " + (err && err.message ? err.message : String(err)));
                term.write(PROMPT + line);
            });
            return;
        }
        if (response) term.write(response);
        term.write(PROMPT);
    }

    return {
        /** The text typed so far on the current line. */
        get line() { return line; },
        /** Every submitted command, oldest first. */
        get entries() { return entries.slice(); },
        /** Print the banner and the first prompt. */
        start() { term.write(BANNER); },
        /** One key event: key is the typed text, keyCode as in a DOM keydown (13 Enter, 8 Backspace). */
        key(key, keyCode) {
            if (keyCode === 13) {
                submit();
            } else if (keyCode === 8) {
                if (line) {
                    line = line.slice(0, line.length - 1);
                    term.write("\b \b");
                }
            } else {
                line += key;
                term.write(key);
            }
        },
        paste(data) {
            line += data;
            term.write(data);
        }
    };
}
