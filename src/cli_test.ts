function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function runCli(arguments_: readonly string[]) {
  return await new Deno.Command(Deno.execPath(), {
    args: ["run", "--allow-read", "--allow-write", "src/cli.ts", ...arguments_],
    cwd: Deno.cwd(),
    stdout: "piped",
    stderr: "piped",
  }).output();
}

Deno.test("directory transpilation preserves its tree and skips declarations", async () => {
  const root = await Deno.makeTempDir();
  const input = `${root}/source`;
  const output = `${root}/output`;
  try {
    await Deno.mkdir(`${input}/nested`, { recursive: true });
    await Deno.writeTextFile(
      `${input}/main.tlua`,
      "local value: number = 42\n",
    );
    await Deno.writeTextFile(
      `${input}/nested/library.d.tlua`,
      "declare const x: number\n",
    );
    const execution = await runCli(["transpile", input, "--out-dir", output]);
    assert(execution.success, new TextDecoder().decode(execution.stderr));
    assert(
      (await Deno.readTextFile(`${output}/main.lua`)).endsWith("= 42\n"),
      "output missing",
    );
    try {
      await Deno.stat(`${output}/nested/library.d.lua`);
      throw new Error("declaration output was written");
    } catch (error) {
      assert(
        error instanceof Deno.errors.NotFound,
        "unexpected declaration stat error",
      );
    }
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});

Deno.test("directory transpilation performs no writes after a syntax error", async () => {
  const root = await Deno.makeTempDir();
  const input = `${root}/source`;
  const output = `${root}/output`;
  try {
    await Deno.mkdir(input);
    await Deno.writeTextFile(`${input}/valid.tlua`, "return 42\n");
    await Deno.writeTextFile(`${input}/broken.tlua`, "return (42\n");
    const execution = await runCli(["transpile", input, "--out-dir", output]);
    assert(!execution.success, "syntax error should fail the command");
    try {
      await Deno.stat(output);
      throw new Error(
        "output directory was created before validation completed",
      );
    } catch (error) {
      assert(
        error instanceof Deno.errors.NotFound,
        "unexpected output stat error",
      );
    }
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});

Deno.test("single-file transpilation writes Lua to stdout", async () => {
  const path = await Deno.makeTempFile({ suffix: ".tlua" });
  try {
    await Deno.writeTextFile(path, "return 21 * 2\n");
    const execution = await runCli(["transpile", path]);
    assert(execution.success, new TextDecoder().decode(execution.stderr));
    assert(
      new TextDecoder().decode(execution.stdout) === "return 21 * 2\n",
      "wrong stdout",
    );
  } finally {
    await Deno.remove(path);
  }
});

Deno.test("invalid invocation identifies the tablua command", async () => {
  const execution = await runCli([]);
  assert(!execution.success, "invalid invocation should fail");
  const error = new TextDecoder().decode(execution.stderr);
  assert(error.startsWith("tablua: usage: tablua "), "wrong command name");
});
