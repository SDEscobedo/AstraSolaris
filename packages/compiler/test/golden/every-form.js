// Terminal script (partial implementation of Astra 1.1) compiled to JavaScript by the terminal script compiler 0.3.0.
// Source: every-form.astra (53 commands). Generated file: edit the source and compile it again.
//
// run(model, options) executes the commands in order through model.execute(line), the
// Solar System model's command controller (the same path as typing them in its terminal),
// and resolves to the answers: [{ line, text, answer }].
//   options.beforeCommand(command): awaited before each command (the model waits for the scene)
//   options.onAnswer(result):       called after each answer

export const astra = { language: "Astra", version: "1.1", profile: "terminal", compiler: "0.3.0", target: "javascript", source: "every-form.astra" };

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
    { line: 23, form: "sunspot filter on", text: "sunspot filter on", interactive: false },
    { line: 24, form: "sunspot filter off", text: "sunspot filter off", interactive: false },
    { line: 25, form: "exposure", text: "exposure", interactive: false },
    { line: 26, form: "exposure auto", text: "exposure auto", interactive: false },
    { line: 27, form: "exposure lock", text: "exposure lock", interactive: false },
    { line: 28, form: "exposure <EV>", text: "exposure 12", interactive: false },
    { line: 29, form: "create spline", text: "create spline", interactive: false },
    { line: 30, form: "close spline editor", text: "close spline editor", interactive: false },
    { line: 31, form: "create reference sphere", text: "create reference sphere", interactive: false },
    { line: 32, form: "hide venus atmosphere", text: "hide venus atmosphere", interactive: false },
    { line: 33, form: "show venus atmosphere", text: "show venus atmosphere", interactive: false },
    { line: 34, form: "hide lens flares", text: "hide lens flares", interactive: false },
    { line: 35, form: "show lens flares", text: "show lens flares", interactive: false },
    { line: 36, form: "hide orbits", text: "hide orbits", interactive: false },
    { line: 37, form: "show orbits", text: "show orbits", interactive: false },
    { line: 38, form: "hide planet orbits", text: "hide planet orbits", interactive: false },
    { line: 39, form: "show planet orbits", text: "show planet orbits", interactive: false },
    { line: 40, form: "hide moon orbits", text: "hide moon orbits", interactive: false },
    { line: 41, form: "show moon orbits", text: "show moon orbits", interactive: false },
    { line: 42, form: "hide dwarf planet orbits", text: "hide dwarf planet orbits", interactive: false },
    { line: 43, form: "show dwarf planet orbits", text: "show dwarf planet orbits", interactive: false },
    { line: 44, form: "hide asteroid orbits", text: "hide asteroid orbits", interactive: false },
    { line: 45, form: "show asteroid orbits", text: "show asteroid orbits", interactive: false },
    { line: 46, form: "hide comet orbits", text: "hide comet orbits", interactive: false },
    { line: 47, form: "show comet orbits", text: "show comet orbits", interactive: false },
    { line: 48, form: "hide <object>", text: "hide reference sphere", interactive: false },
    { line: 49, form: "show <object>", text: "show reference sphere", interactive: false },
    { line: 50, form: "load xyz", text: "load xyz", interactive: true },
    { line: 51, form: "unload", text: "unload", interactive: false },
    { line: 52, form: "closest <object>", text: "closest Earth", interactive: false },
    { line: 53, form: "clear", text: "clear", interactive: false }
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
    // line 23: sunspot filter on
    await step(22);
    // line 24: sunspot filter off
    await step(23);
    // line 25: exposure
    await step(24);
    // line 26: exposure auto
    await step(25);
    // line 27: exposure lock
    await step(26);
    // line 28: exposure 12
    await step(27);
    // line 29: create spline
    await step(28);
    // line 30: close spline editor
    await step(29);
    // line 31: create reference sphere
    await step(30);
    // line 32: hide venus atmosphere
    await step(31);
    // line 33: show venus atmosphere
    await step(32);
    // line 34: hide lens flares
    await step(33);
    // line 35: show lens flares
    await step(34);
    // line 36: hide orbits
    await step(35);
    // line 37: show orbits
    await step(36);
    // line 38: hide planet orbits
    await step(37);
    // line 39: show planet orbits
    await step(38);
    // line 40: hide moon orbits
    await step(39);
    // line 41: show moon orbits
    await step(40);
    // line 42: hide dwarf planet orbits
    await step(41);
    // line 43: show dwarf planet orbits
    await step(42);
    // line 44: hide asteroid orbits
    await step(43);
    // line 45: show asteroid orbits
    await step(44);
    // line 46: hide comet orbits
    await step(45);
    // line 47: show comet orbits
    await step(46);
    // line 48: hide reference sphere
    await step(47);
    // line 49: show reference sphere
    await step(48);
    // line 50: load xyz (interactive: opens a file picker and waits for the chosen file)
    await step(49);
    // line 51: unload
    await step(50);
    // line 52: closest Earth
    await step(51);
    // line 53: clear
    await step(52);
    return answers;
}
