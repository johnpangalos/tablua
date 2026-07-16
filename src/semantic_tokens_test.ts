import { semanticTokens, semanticTokenTypes } from "./semantic_tokens.ts";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function classifiedTokens(source: string): ReadonlyMap<string, string> {
  const lines = source.split("\n");
  const encoded = semanticTokens(source);
  const classified = new Map<string, string>();
  let line = 0;
  let character = 0;
  for (let index = 0; index < encoded.length; index += 5) {
    line += encoded[index];
    character = encoded[index] === 0
      ? character + encoded[index + 1]
      : encoded[index + 1];
    const text = lines[line].slice(character, character + encoded[index + 2]);
    classified.set(`${line}:${text}`, semanticTokenTypes[encoded[index + 3]]);
  }
  return classified;
}

Deno.test("semantic highlighting distinguishes predicate values and types", () => {
  const source =
    `function isUser(value: unknown): value is User\n  return type(value) == "table"\nend\ndeclare function externalLog(message: string): void\n`;
  const tokens = classifiedTokens(source);
  assert(
    tokens.get("0:isUser") === "function",
    "function name was misclassified",
  );
  assert(
    tokens.get("0:value") === "variable",
    "predicate value was misclassified",
  );
  assert(tokens.get("0:User") === "type", "predicate type was misclassified");
  assert(
    tokens.get("1:type") === "function",
    "Lua type function was misclassified",
  );
  assert(
    tokens.get("3:externalLog") === "function",
    "declared function was misclassified",
  );
  assert(tokens.get("3:string") === "type", "parameter type was misclassified");
});
