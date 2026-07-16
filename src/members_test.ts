import { typeCheck, typeCheckFiles } from "./mod.ts";
import type { Diagnostic } from "./types.ts";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function codes(diagnostics: readonly Diagnostic[]): string {
  return diagnostics.map((entry) => `${entry.code}:${entry.message}`).join(
    "\n",
  );
}

function check(source: string): readonly Diagnostic[] {
  return typeCheck(source, { path: "member.tlua" }).diagnostics;
}

Deno.test("a member missing from a declared object type is reported", () => {
  const diagnostics = check(
    `declare const config: { size: number }\nprint(config.colour)\n`,
  );
  assert(
    diagnostics.length === 1,
    `expected one diagnostic, got ${codes(diagnostics)}`,
  );
  assert(
    diagnostics[0].code === "TLUA2003",
    `wrong code: ${codes(diagnostics)}`,
  );
  assert(
    diagnostics[0].message.includes(`"colour"`),
    `message should name the missing member: ${codes(diagnostics)}`,
  );
});

Deno.test("a member present on a declared object type is accepted", () => {
  const diagnostics = check(
    `declare const config: { size: number }\nprint(config.size)\n`,
  );
  assert(
    diagnostics.length === 0,
    `expected no diagnostics, got ${codes(diagnostics)}`,
  );
});

Deno.test("member resolution follows named type aliases", () => {
  const diagnostics = check(
    `type Config = { size: number }\ndeclare const config: Config\nprint(config.colour)\n`,
  );
  assert(
    diagnostics.length === 1,
    `expected one diagnostic, got ${codes(diagnostics)}`,
  );
  assert(
    diagnostics[0].code === "TLUA2003",
    `wrong code: ${codes(diagnostics)}`,
  );
});

Deno.test("member resolution descends nested object types", () => {
  const source =
    `declare const app: { window: { title: string } }\nprint(app.window.hieght)\n`;
  const diagnostics = check(source);
  assert(
    diagnostics.length === 1,
    `expected one diagnostic, got ${codes(diagnostics)}`,
  );
  assert(
    diagnostics[0].message.includes(`"app.window"`),
    `message should name the resolved path: ${codes(diagnostics)}`,
  );
  assert(
    source.slice(diagnostics[0].span.start, diagnostics[0].span.end) ===
      "hieght",
    "span should cover the offending member name",
  );
});

Deno.test("an undeclared base is not reported", () => {
  const diagnostics = check(`print(mystery.whatever)\n`);
  assert(
    diagnostics.length === 0,
    `expected no diagnostics, got ${codes(diagnostics)}`,
  );
});

Deno.test("an index signature admits any member name", () => {
  const diagnostics = check(
    `declare const lookup: { [key: string]: number }\nprint(lookup.anything)\n`,
  );
  assert(
    diagnostics.length === 0,
    `expected no diagnostics, got ${codes(diagnostics)}`,
  );
});

Deno.test("a union type is not resolved, so no member is reported", () => {
  const diagnostics = check(
    `declare const either: { a: number } | { b: number }\nprint(either.c)\n`,
  );
  assert(
    diagnostics.length === 0,
    `expected no diagnostics, got ${codes(diagnostics)}`,
  );
});

Deno.test("assigning a new member is not reported", () => {
  const diagnostics = check(
    `declare const store: { known: number }\nstore.fresh = 1\n`,
  );
  assert(
    diagnostics.length === 0,
    `expected no diagnostics, got ${codes(diagnostics)}`,
  );
});

Deno.test("a cyclic alias terminates without reporting", () => {
  const diagnostics = check(
    `type Loop = Ring\ntype Ring = Loop\ndeclare const value: Loop\nprint(value.anything)\n`,
  );
  assert(
    diagnostics.length === 0,
    `expected no diagnostics, got ${codes(diagnostics)}`,
  );
});

Deno.test("ambient declarations reach other files in the project", () => {
  const result = typeCheckFiles([
    {
      path: "sdk.d.tlua",
      source:
        `type Graphics = { clear: number }\ndeclare const sdk: { graphics: Graphics }\n`,
    },
    { path: "game.tlua", source: `print(sdk.graphics.claer)\n` },
  ]);
  assert(
    result.diagnostics.length === 1,
    `expected one diagnostic, got ${codes(result.diagnostics)}`,
  );
  assert(
    result.diagnostics[0].code === "TLUA2003" &&
      result.diagnostics[0].path === "game.tlua",
    `expected the miss reported in game.tlua: ${codes(result.diagnostics)}`,
  );
});
