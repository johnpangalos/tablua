import { diagnostic } from "./source.ts";
import { scan, type Token } from "./scanner.ts";
import type { Diagnostic } from "./types.ts";
import { parseWithBaba, validateWithBaba } from "./baba_parser.ts";
import type { SyntaxCursor } from "./generated/wasm/mod.ts";
import { collectErasures } from "./erase.ts";

export interface ParsedSource {
  readonly tokens: readonly Token[];
  readonly diagnostics: readonly Diagnostic[];
  /** Parse tree with type syntax intact; absent when `diagnostics` is not empty. */
  readonly cursor?: SyntaxCursor;
}

const closingDelimiter = new Map([
  ["(", ")"],
  ["[", "]"],
  ["{", "}"],
]);
const openingDelimiter = new Map(
  [...closingDelimiter].map(([open, close]) => [close, open]),
);

export function parseSource(source: string, path: string): ParsedSource {
  const scanned = scan(source, path);
  const diagnostics = [...scanned.diagnostics];
  const delimiters: Token[] = [];
  const blocks: Token[] = [];
  const erasures = collectErasures(source, scanned.tokens);
  let blocksAwaitingDo = 0;

  for (const token of scanned.tokens) {
    if (token.kind === "comment" || token.kind === "string") continue;
    if (
      erasures.some((span) =>
        token.start >= span.start && token.end <= span.end
      )
    ) {
      continue;
    }
    if (token.text === "function" || token.text === "if") blocks.push(token);
    if (token.text === "while" || token.text === "for") {
      blocks.push(token);
      blocksAwaitingDo++;
    } else if (token.text === "repeat") {
      blocks.push(token);
    } else if (token.text === "do") {
      if (blocksAwaitingDo > 0) blocksAwaitingDo--;
      else blocks.push(token);
    } else if (token.text === "end") {
      const opening = blocks.at(-1);
      if (opening?.text === "repeat" || opening === undefined) {
        diagnostics.push(diagnostic(
          source,
          path,
          "TLUA1006",
          `unexpected "end" at offset ${token.start}`,
          token.start,
          token.end,
        ));
      } else {
        blocks.pop();
      }
    } else if (token.text === "until") {
      if (blocks.at(-1)?.text === "repeat") blocks.pop();
      else {
        diagnostics.push(diagnostic(
          source,
          path,
          "TLUA1006",
          `unexpected "until" at offset ${token.start}`,
          token.start,
          token.end,
        ));
      }
    }
    if (closingDelimiter.has(token.text)) {
      delimiters.push(token);
      continue;
    }
    const expectedOpening = openingDelimiter.get(token.text);
    if (expectedOpening === undefined) continue;
    const opening = delimiters.pop();
    if (opening?.text === expectedOpening) continue;
    diagnostics.push(diagnostic(
      source,
      path,
      "TLUA1003",
      `unexpected ${
        JSON.stringify(token.text)
      } at offset ${token.start}; expected it to close ${
        JSON.stringify(opening?.text ?? "nothing")
      }`,
      token.start,
      token.end,
    ));
  }

  for (const opening of delimiters) {
    diagnostics.push(diagnostic(
      source,
      path,
      "TLUA1004",
      `${
        JSON.stringify(opening.text)
      } at offset ${opening.start} is not closed`,
      opening.start,
      opening.end,
    ));
  }

  for (const opening of blocks) {
    diagnostics.push(diagnostic(
      source,
      path,
      "TLUA1007",
      `${
        JSON.stringify(opening.text)
      } block at offset ${opening.start} is not closed`,
      opening.start,
      opening.end,
    ));
  }

  if (
    diagnostics.length === 0 &&
    !validateWithBaba(source, scanned.tokens, erasures)
  ) {
    diagnostics.push(diagnostic(
      source,
      path,
      "TLUA1005",
      "source does not match the tablua lexical grammar",
      0,
      source.length,
    ));
  }

  if (diagnostics.length > 0) return { tokens: scanned.tokens, diagnostics };
  return {
    tokens: scanned.tokens,
    diagnostics,
    cursor: parseWithBaba(source, scanned.tokens),
  };
}
