import { typeCheck } from "./mod.ts";

/**
 * tablua accepts Lua 5.4, so valid Lua must stay valid. Nothing asserted that
 * before, which is how leading `type`/`import`/`export`/`declare` came to be
 * rejected in statement position: none of them are reserved words in Lua.
 */

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function parses(source: string): boolean {
  return typeCheck(source + "\n", { path: "compat.tlua" }).diagnostics
    .filter((entry) => entry.code.startsWith("TLUA1")).length === 0;
}

/** Words the grammar reads as leading keywords, none reserved by Lua. */
const CONTEXTUAL_KEYWORDS = ["type", "import", "export", "declare"];

/** Every position where Lua allows a plain identifier. */
const IDENTIFIER_POSITIONS: readonly [string, (word: string) => string][] = [
  ["local binding", (w) => `local ${w} = 1`],
  ["table field name", (w) => `local t = { ${w} = 1 }`],
  ["bare table field", (w) => `local t = { ${w} }`],
  ["field access", (w) => `local x = t.${w}`],
  ["field assignment", (w) => `t.${w} = 1`],
  ["dotted function name", (w) => `function M.${w}() end`],
  ["method name", (w) => `function M:${w}() end`],
  ["method call", (w) => `t:${w}()`],
  ["parameter name", (w) => `local function f(${w}) end`],
  ["numeric for variable", (w) => `for ${w} = 1, 3 do end`],
  ["generic for variable", (w) => `for ${w} in pairs(t) do end`],
  ["statement call", (w) => `${w}("x")`],
  ["statement assignment", (w) => `${w} = 1`],
  ["expression call", (w) => `local v = ${w}("x")`],
  ["string-argument call", (w) => `${w} "x"`],
  ["call argument", (w) => `f(${w})`],
  ["multiple assignment", (w) => `local a, ${w} = 1, 2`],
];

Deno.test("contextual keywords stay usable as plain Lua identifiers", () => {
  for (const word of CONTEXTUAL_KEYWORDS) {
    for (const [position, build] of IDENTIFIER_POSITIONS) {
      const source = build(word);
      assert(parses(source), `${word} in ${position} was rejected: ${source}`);
    }
  }
});

Deno.test("Playdate-style import statements parse", () => {
  assert(
    parses(`import "CoreLibs/graphics"\nlocal x = 1`),
    "a bare import statement was rejected",
  );
});

Deno.test("ordinary Lua 5.4 syntax parses", () => {
  const sources = [
    `local function f() return 1 end`,
    `local T = {}\nfunction T:go(x) return x end`,
    `local t = { a = 1, b = 2, }`,
    `local s = ("x"):upper()`,
    `local function f(...) return ... end`,
    `for i = 1, 3 do\n  goto continue\n  ::continue::\nend`,
    `while true do break end`,
    `repeat until true`,
    `local s = [[hello]]`,
    `--[[ hi ]]\nlocal x = 1`,
    `local b = not (1 == 2) and true or false`,
    `local a, b = 1, 2`,
    `print "hi"`,
    `local function f(t) end\nf{ a = 1 }`,
    `local x = 2 ^ 3 % 5`,
  ];
  for (const source of sources) {
    assert(parses(source), `valid Lua was rejected: ${source}`);
  }
});

Deno.test("type syntax still parses", () => {
  const sources = [
    `type Config = { size: number }`,
    `export type Name = string`,
    `import type { A } from "./m"`,
    `declare const v: { a: number }`,
    `declare function log(m: string): void`,
    `type B<V> = { value: V }`,
    `type I = string | number`,
    `type N = { a: number } & { b: number }`,
    `type O = string?`,
    `type P = number[]`,
    `type C = [number, number]`,
    `local x: string = y as string`,
  ];
  for (const source of sources) {
    assert(parses(source), `type syntax was rejected: ${source}`);
  }
});

Deno.test("malformed source is still rejected", () => {
  const sources = [
    `local x: = 5`,
    `local x = = 1`,
    `function f( end`,
  ];
  for (const source of sources) {
    assert(!parses(source), `malformed source was accepted: ${source}`);
  }
  // Not asserted here: a truncated type declaration such as `type Config =`.
  // Validation erases type syntax before parsing, so malformed types never
  // reach the grammar and are accepted. That predates this change.
});
