import { transpile, typeCheck, typeCheckFiles } from "./mod.ts";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

Deno.test("plain Lua is emitted byte for byte", () => {
  const source = `-- values\nlocal values = { 1, 2, 3 }\nreturn #values\n`;
  const result = transpile(source, { path: "plain.tlua" });
  assert(result.ok, "plain Lua should parse");
  assert(result.lua === source, "plain Lua changed during transpilation");
});

Deno.test("all typed syntax is erased without moving runtime characters", () => {
  const source =
    `type Pair<T> = [T, T]\nexport type Name = string\nimport type { User as Person } from "./user"\nfunction first<T extends unknown>(value?: T): T\n  return value as T\nend\nlocal answer: number = first::<number>(42)\n`;
  const result = transpile(source, { path: "typed.tlua" });
  assert(result.ok, "typed source should parse");
  assert(result.lua.length === source.length, "output length changed");
  assert(
    result.lua.match(/\r\n|\r|\n/gu)?.join("") ===
      source.match(/\r\n|\r|\n/gu)?.join(""),
    "line endings changed",
  );
  for (const runtimeText of ["function", "first", "value", "return", "42"]) {
    assert(
      result.lua.indexOf(runtimeText) === source.indexOf(runtimeText),
      `${runtimeText} moved in the output`,
    );
  }
  assert(!result.lua.includes("Pair"), "type alias was not erased");
  assert(!result.lua.includes("::<number>"), "generic call was not erased");
});

Deno.test("structural and function type annotations erase cleanly", () => {
  const source =
    `local callback: (value: string) => number = function(value) return #value end\nlocal record: { name: string; age?: number; [key: string]: unknown } = { name = "Lua" }\n`;
  const result = transpile(source);
  assert(result.ok, "complex type annotations should parse");
  assert(result.lua.includes("function(value)"), "runtime function was erased");
  assert(result.lua.includes(`{ name = "Lua" }`), "runtime table was erased");
});

Deno.test("comments and arbitrary long bracket strings are untouched", () => {
  const source =
    `--[==[ local hidden: string ]==]\nlocal text = [===[value as number\n: string]===]\n`;
  const result = transpile(source);
  assert(result.ok, "long brackets should parse");
  assert(result.lua === source, "comment or long string was modified");
});

Deno.test("declaration files become whitespace", () => {
  const source =
    `export type Name = string\ndeclare const version: string\ndeclare function print(value: any): void`;
  const result = transpile(source);
  assert(result.ok, "declarations should parse");
  assert(
    result.lua.replace(/[\r\n ]/gu, "") === "",
    "declaration text remains",
  );
});

Deno.test("syntax failures return diagnostics and no Lua", () => {
  for (
    const source of [
      "local value = (1",
      "if true then\nreturn 1",
      "local s = 'open",
    ]
  ) {
    const result = transpile(source, { path: "broken.tlua" });
    assert(!result.ok, `${JSON.stringify(source)} unexpectedly parsed`);
    assert(
      result.diagnostics[0].path === "broken.tlua",
      "diagnostic lost its path",
    );
  }
});

Deno.test("literal initializer mismatches are diagnosed with UTF-16 positions", () => {
  const source = `-- 😀\r\nlocal name: string = 42`;
  const result = typeCheck(source, { path: "types.tlua" });
  assert(result.diagnostics.length === 1, "expected one mismatch");
  const mismatch = result.diagnostics[0];
  assert(mismatch.code === "TLUA2001", "unexpected diagnostic code");
  assert(
    mismatch.span.start === source.indexOf("42"),
    "span is not UTF-16 based",
  );
  assert(
    mismatch.span.startPosition.line === 2 &&
      mismatch.span.startPosition.column === 22,
    "unexpected one-based position",
  );
});

Deno.test("known function calls enforce required and optional arity", () => {
  const source =
    `function greet(name: string, suffix?: string): string\nreturn name\nend\ngreet()\ngreet("Lua", "!", "extra")`;
  const result = typeCheck(source);
  assert(
    result.diagnostics.filter((entry) => entry.code === "TLUA2002").length ===
      2,
    "expected too-few and too-many argument diagnostics",
  );
});

Deno.test("project checking reports duplicate and missing relative modules", () => {
  const result = typeCheckFiles([
    { path: "src/main.tlua", source: `return require("./missing")` },
    { path: "src/main.tlua", source: "return 1" },
  ]);
  assert(
    result.diagnostics.some((entry) => entry.code === "TLUA3001"),
    "duplicate path was not diagnosed",
  );
  assert(
    result.diagnostics.some((entry) => entry.code === "TLUA3002"),
    "missing module was not diagnosed",
  );
});

Deno.test("project checking diagnoses runtime require cycles", () => {
  const result = typeCheckFiles([
    { path: "a.tlua", source: `return require("./b")` },
    { path: "b.tlua", source: `return require("./a")` },
  ]);
  const cycle = result.diagnostics.find((entry) => entry.code === "TLUA3003");
  assert(cycle !== undefined, "runtime cycle was not diagnosed");
  assert(
    cycle.message.includes("a.tlua") && cycle.message.includes("b.tlua"),
    "cycle lacks evidence",
  );
});

Deno.test("representative emitted code executes as Lua 5.4", async () => {
  const source =
    `local total: number = 0\nlocal values <const> = { 20, 22 }\nfor index: number, value: number in ipairs(values) do\n  total = total + value\nend\n::done::\nprint(total)\n`;
  const result = transpile(source, { path: "execute.tlua" });
  assert(result.ok, "representative source should transpile");
  const path = await Deno.makeTempFile({ suffix: ".lua" });
  try {
    await Deno.writeTextFile(path, result.lua);
    const execution = await new Deno.Command("lua5.4", {
      args: [path],
      stdout: "piped",
      stderr: "piped",
    }).output();
    assert(execution.success, new TextDecoder().decode(execution.stderr));
    assert(
      new TextDecoder().decode(execution.stdout) === "42\n",
      "unexpected Lua output",
    );
  } finally {
    await Deno.remove(path);
  }
});

Deno.test("method syntax and Lua 5.4 operators remain runtime syntax", () => {
  const source =
    `local object = {}\nfunction object:method(value) self.value = value end\nlocal x = 0x1.fp+2 // 2 << 1 | 3 & 7\nobject:method(x)\nreturn object.value\n`;
  const result = transpile(source);
  assert(result.ok, "Lua 5.4 fixture should parse");
  assert(result.lua === source, "runtime method or operator syntax was erased");
});
