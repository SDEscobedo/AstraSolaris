// Terminal script (partial implementation of Astra 1.1) compiled to JavaScript by the terminal script compiler 0.2.0.
// Source: every-form.astra (37 commands). Generated file: edit the source and compile it again.
//
// run(model, options) executes the commands in order through model.execute(line), the
// Solar System model's command controller (the same path as typing them in its terminal),
// and resolves to the answers: [{ line, text, answer }].
//   options.beforeCommand(command): awaited before each command (the model waits for the scene)
//   options.onAnswer(result):       called after each answer

export const astra = { language: "Astra", version: "1.1", profile: "terminal", compiler: "0.2.0", target: "javascript", source: "every-form.astra" };

export const commands = [
    { line: 1, form: "mode", text: "mode", interactive: false },
    { line: 2, form: "mode normal", text: "mode normal", interactive: false },
    { line: 3, form: "mode scientific", text: "mode scientific", interactive: false },
    { line: 4, form: "date", text: "date", interactive: false },
    { line: 5, form: "date now", text: "date now", interactive: false },
    { line: 6, form: "date YYYY-MM-DD[THH:MM[:SS]]", text: "date 2030-06-01T00:00", interactive: false },
    { line: 7, form: "link", text: "link", interactive: false },
    { line: 8, form: "goto <object>", text: "goto Mars", interactive: false },
    { line: 9, form: "jump to <object>", text: "jump to Europa", interactive: false },
    { line: 10, form: "target <object>", text: "target Jupiter", interactive: false },
    { line: 11, form: "view <object> from <object>", text: "view Moon from Earth", interactive: false },
    { line: 12, form: "approach", text: "approach", interactive: false },
    { line: 13, form: "away", text: "away", interactive: false },
    { line: 14, form: "zoom", text: "zoom", interactive: false },
    { line: 15, form: "-zoom", text: "-zoom", interactive: false },
    { line: 16, form: "around", text: "around", interactive: false },
    { line: 17, form: "-around", text: "-around", interactive: false },
    { line: 18, form: "post processor on", text: "post processor on", interactive: false },
    { line: 19, form: "post processor off", text: "post processor off", interactive: false },
    { line: 20, form: "filters", text: "filters", interactive: false },
    { line: 21, form: "solar filter on", text: "solar filter on", interactive: false },
    { line: 22, form: "solar filter off", text: "solar filter off", interactive: false },
    { line: 23, form: "create spline", text: "create spline", interactive: false },
    { line: 24, form: "close spline editor", text: "close spline editor", interactive: false },
    { line: 25, form: "create reference sphere", text: "create reference sphere", interactive: false },
    { line: 26, form: "hide venus atmosphere", text: "hide venus atmosphere", interactive: false },
    { line: 27, form: "show venus atmosphere", text: "show venus atmosphere", interactive: false },
    { line: 28, form: "hide lens flares", text: "hide lens flares", interactive: false },
    { line: 29, form: "show lens flares", text: "show lens flares", interactive: false },
    { line: 30, form: "hide orbits", text: "hide orbits", interactive: false },
    { line: 31, form: "show orbits", text: "show orbits", interactive: false },
    { line: 32, form: "hide <object>", text: "hide reference sphere", interactive: false },
    { line: 33, form: "show <object>", text: "show reference sphere", interactive: false },
    { line: 34, form: "load xyz", text: "load xyz", interactive: true },
    { line: 35, form: "unload", text: "unload", interactive: false },
    { line: 36, form: "closest <object>", text: "closest Earth", interactive: false },
    { line: 37, form: "clear", text: "clear", interactive: false }
];

export async function run(model, options) {
    const opts = options || {};
    const answers = [];
    async function step(index) {
        const command = commands[index];
        if (opts.beforeCommand) await opts.beforeCommand(command);
        const answer = await model.execute(command.text);
        const result = { line: command.line, text: command.text, answer: answer == null ? "" : String(answer) };
        answers.push(result);
        if (opts.onAnswer) opts.onAnswer(result);
    }
    // line 1: mode
    await step(0);
    // line 2: mode normal
    await step(1);
    // line 3: mode scientific
    await step(2);
    // line 4: date
    await step(3);
    // line 5: date now
    await step(4);
    // line 6: date 2030-06-01T00:00
    await step(5);
    // line 7: link
    await step(6);
    // line 8: goto Mars
    await step(7);
    // line 9: jump to Europa
    await step(8);
    // line 10: target Jupiter
    await step(9);
    // line 11: view Moon from Earth
    await step(10);
    // line 12: approach
    await step(11);
    // line 13: away
    await step(12);
    // line 14: zoom
    await step(13);
    // line 15: -zoom
    await step(14);
    // line 16: around
    await step(15);
    // line 17: -around
    await step(16);
    // line 18: post processor on
    await step(17);
    // line 19: post processor off
    await step(18);
    // line 20: filters
    await step(19);
    // line 21: solar filter on
    await step(20);
    // line 22: solar filter off
    await step(21);
    // line 23: create spline
    await step(22);
    // line 24: close spline editor
    await step(23);
    // line 25: create reference sphere
    await step(24);
    // line 26: hide venus atmosphere
    await step(25);
    // line 27: show venus atmosphere
    await step(26);
    // line 28: hide lens flares
    await step(27);
    // line 29: show lens flares
    await step(28);
    // line 30: hide orbits
    await step(29);
    // line 31: show orbits
    await step(30);
    // line 32: hide reference sphere
    await step(31);
    // line 33: show reference sphere
    await step(32);
    // line 34: load xyz (interactive: opens a file picker and waits for the chosen file)
    await step(33);
    // line 35: unload
    await step(34);
    // line 36: closest Earth
    await step(35);
    // line 37: clear
    await step(36);
    return answers;
}
