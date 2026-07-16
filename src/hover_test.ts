import { hoverAt, hoverMarkdown } from "./hover.ts";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

Deno.test("value hover contains its expression, type, and documentation", () => {
  const source =
    `--- The answer to everything.\nlocal answer: number = 42\nprint(answer)\n`;
  const hover = hoverAt(source, source.lastIndexOf("answer") + 1);
  assert(hover !== undefined, "expected hover information");
  assert(hover.expression === "local answer: number = 42", "wrong expression");
  assert(hover.type === "number", "wrong type");
  assert(
    hover.documentation === "The answer to everything.",
    "documentation missing",
  );
  assert(
    hoverMarkdown(hover) ===
      "```tlua\nlocal answer: number = 42\n```\n\n```tlua\nnumber\n```\n\nThe answer to everything.",
    "wrong hover markdown",
  );
});

Deno.test("function hover contains its signature and callable type", () => {
  const source =
    `--- Greets one person.\nfunction greet(name: string): string\n  return "Hello " .. name\nend\n\ngreet("Ada")\n`;
  const hover = hoverAt(source, source.lastIndexOf("greet") + 1);
  assert(hover !== undefined, "expected function hover information");
  assert(
    hover.expression === "function greet(name: string): string",
    "wrong function expression",
  );
  assert(hover.type === "(name: string) => string", "wrong function type");
  assert(
    hover.documentation === "Greets one person.",
    "function documentation missing",
  );
});

Deno.test("standard functions provide built-in documentation", () => {
  const source = "print(42)";
  const hover = hoverAt(source, 1);
  assert(hover !== undefined, "expected built-in hover information");
  assert(hover.type === "(...: any) => void", "wrong built-in type");
  assert(
    hover.documentation?.includes("standard output"),
    "built-in documentation missing",
  );
});
