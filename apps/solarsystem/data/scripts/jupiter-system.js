// Terminal script (partial implementation of Astra 1.1) compiled to JavaScript by the terminal script compiler 0.2.0.
// Source: jupiter-system.astra (6 commands). Generated file: edit the source and compile it again.
//
// run(model, options) executes the commands in order through model.execute(line), the
// Solar System model's command controller (the same path as typing them in its terminal),
// and resolves to the answers: [{ line, text, answer }].
//   options.beforeCommand(command): awaited before each command (the model waits for the scene)
//   options.onAnswer(result):       called after each answer

export const astra = { language: "Astra", version: "1.1", profile: "terminal", compiler: "0.2.0", target: "javascript", source: "jupiter-system.astra" };

export const commands = [
    { line: 1, form: "date YYYY-MM-DD[THH:MM[:SS]]", text: "date 2027-01-01", interactive: false },
    { line: 2, form: "goto <object>", text: "goto Jupiter", interactive: false },
    { line: 3, form: "approach", text: "approach", interactive: false },
    { line: 4, form: "around", text: "around", interactive: false },
    { line: 5, form: "target <object>", text: "target Europa", interactive: false },
    { line: 6, form: "jump to <object>", text: "jump to Europa", interactive: false }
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
    // line 1: date 2027-01-01
    await step(0);
    // line 2: goto Jupiter
    await step(1);
    // line 3: approach
    await step(2);
    // line 4: around
    await step(3);
    // line 5: target Europa
    await step(4);
    // line 6: jump to Europa
    await step(5);
    return answers;
}
