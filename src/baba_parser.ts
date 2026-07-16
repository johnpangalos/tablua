import { embeddedParserPlan, embeddedParserWasm } from "./generated/assets.ts";
import { createParser } from "./generated/wasm/mod.ts";
import type { SyntaxCursor } from "./generated/wasm/mod.ts";
import type { Token } from "./scanner.ts";
import type { ErasureSpan } from "./erase.ts";

const parser = createParser({
  bytes: embeddedParserWasm,
  plan: embeddedParserPlan,
});

function blankPreservingLines(text: string): string {
  return text.split("").map((character) =>
    character === "\r" || character === "\n" ? character : " "
  ).join("");
}

function longStringPlaceholder(text: string): string {
  const characters = blankPreservingLines(text).split("");
  characters[0] = '"';
  characters[1] = "x";
  characters[2] = '"';
  return characters.join("");
}

/**
 * Rewrite the parts of `source` the grammar cannot accept, preserving every
 * offset so spans still index the original text.
 *
 * The grammar has no comment rule, and its STRING token does not cover long
 * brackets, so both are replaced in place. Passing `erasures` additionally
 * blanks type-only syntax, which is what validation wants: it checks the Lua
 * that will actually be emitted. Passing none keeps the types, which is what
 * the type checker wants.
 */
function normalizeForParser(
  source: string,
  tokens: readonly Token[],
  erasures: readonly ErasureSpan[],
): string {
  const characters = source.split("");
  for (const erasure of erasures) {
    const replacement = blankPreservingLines(
      source.slice(erasure.start, erasure.end),
    );
    for (let index = 0; index < replacement.length; index++) {
      characters[erasure.start + index] = replacement[index];
    }
  }
  for (const token of tokens) {
    const replacement = token.kind === "comment"
      ? blankPreservingLines(token.text)
      : token.kind === "string" && token.text.startsWith("[")
      ? longStringPlaceholder(token.text)
      : undefined;
    if (
      replacement === undefined ||
      erasures.some((erasure) =>
        token.start >= erasure.start && token.end <= erasure.end
      )
    ) continue;
    for (let index = 0; index < replacement.length; index++) {
      characters[token.start + index] = replacement[index];
    }
  }
  return characters.join("");
}

export function validateWithBaba(
  source: string,
  tokens: readonly Token[],
  erasures: readonly ErasureSpan[],
): boolean {
  return parser.validate(normalizeForParser(source, tokens, erasures)).ok;
}

/**
 * Parse with type syntax intact and return the tree. Validation erases types
 * before parsing, so the tree it builds cannot answer questions about them.
 */
export function parseWithBaba(
  source: string,
  tokens: readonly Token[],
): SyntaxCursor | undefined {
  const result = parser.parse(normalizeForParser(source, tokens, []));
  return result.ok ? result.cursor : undefined;
}
