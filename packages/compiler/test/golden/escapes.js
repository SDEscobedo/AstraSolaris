// Terminal script (partial implementation of Astra 1.1) compiled to JavaScript by the terminal script compiler 0.3.0.
// Source: escapes.astra (4 commands). Generated file: edit the source and compile it again.
//
// run(model, options) executes the commands in order through model.execute(line), the
// Solar System model's command controller (the same path as typing them in its terminal),
// and resolves to the answers: [{ line, text, answer }].
//   options.beforeCommand(command): awaited before each command (the model waits for the scene)
//   options.onAnswer(result):       called after each answer

export const astra = { language: "Astra", version: "1.1", profile: "terminal", compiler: "0.3.0", target: "javascript", source: "escapes.astra" };

export const commands = [
    { line: 1, form: "hide <object>", text: "hide a \"quoted\" \\\\ name", interactive: false },
    { line: 2, form: "show <object>", text: "show Ganymède", interactive: false },
    { line: 3, form: "goto <object>", text: "goto </script>", interactive: false },
    { line: 4, form: "hide <object>", text: "hide ${x} `y`", interactive: false }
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
    // line 1: hide a "quoted" \\ name
    await step(0);
    // line 2: show Ganymède
    await step(1);
    // line 3: goto </script>
    await step(2);
    // line 4: hide ${x} `y`
    await step(3);
    return answers;
}
