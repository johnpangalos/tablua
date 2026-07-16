import { diagnostic } from "./source.ts";
import type { Diagnostic } from "./types.ts";

export type TokenKind =
  | "identifier"
  | "keyword"
  | "number"
  | "string"
  | "comment"
  | "symbol"
  | "eof";

export interface Token {
  readonly kind: TokenKind;
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

export interface ScanResult {
  readonly tokens: readonly Token[];
  readonly diagnostics: readonly Diagnostic[];
}

const keywords = new Set([
  "and",
  "break",
  "declare",
  "do",
  "else",
  "elseif",
  "end",
  "export",
  "false",
  "for",
  "function",
  "goto",
  "if",
  "import",
  "in",
  "local",
  "nil",
  "not",
  "or",
  "repeat",
  "return",
  "then",
  "true",
  "type",
  "until",
  "while",
]);

const threeCharacterSymbols = new Set(["...", "::="]);
const twoCharacterSymbols = new Set([
  "::",
  "//",
  "<<",
  ">>",
  "==",
  "~=",
  "<=",
  ">=",
  "..",
  "=>",
]);
const oneCharacterSymbols = new Set(
  [..."+-*/%^#&~|<>=(){}[];:,.?"],
);

function longBracketLevel(source: string, start: number): number | undefined {
  if (source[start] !== "[") return undefined;
  let cursor = start + 1;
  while (source[cursor] === "=") cursor++;
  return source[cursor] === "[" ? cursor - start - 1 : undefined;
}

function longBracketEnd(
  source: string,
  start: number,
  level: number,
): number | undefined {
  const closing = `]${"=".repeat(level)}]`;
  const contentStart = start + level + 2;
  const closingStart = source.indexOf(closing, contentStart);
  return closingStart < 0 ? undefined : closingStart + closing.length;
}

function scanQuotedString(source: string, start: number): number | undefined {
  const quote = source[start];
  let cursor = start + 1;
  while (cursor < source.length) {
    const character = source[cursor];
    if (character === quote) return cursor + 1;
    if (character === "\n" || character === "\r") return undefined;
    if (character === "\\") {
      cursor += 2;
    } else {
      cursor++;
    }
  }
  return undefined;
}

function scanNumber(source: string, start: number): number {
  const match = source.slice(start).match(
    /^(?:0[xX](?:[0-9a-fA-F]+(?:\.[0-9a-fA-F]*)?|\.[0-9a-fA-F]+)(?:[pP][+-]?\d+)?|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)/,
  );
  return start + (match?.[0].length ?? 1);
}

export function scan(source: string, path: string): ScanResult {
  const tokens: Token[] = [];
  const diagnostics: Diagnostic[] = [];
  let cursor = 0;

  while (cursor < source.length) {
    const character = source[cursor];
    if (/\s/u.test(character)) {
      cursor++;
      continue;
    }

    if (source.startsWith("--", cursor)) {
      const bracketStart = cursor + 2;
      const level = longBracketLevel(source, bracketStart);
      if (level !== undefined) {
        const end = longBracketEnd(source, bracketStart, level);
        if (end === undefined) {
          diagnostics.push(diagnostic(
            source,
            path,
            "TLUA1002",
            `long comment beginning at offset ${cursor} is not closed`,
            cursor,
            source.length,
          ));
          cursor = source.length;
          continue;
        }
        tokens.push({
          kind: "comment",
          text: source.slice(cursor, end),
          start: cursor,
          end,
        });
        cursor = end;
        continue;
      }
      let end = cursor + 2;
      while (
        end < source.length && source[end] !== "\n" && source[end] !== "\r"
      ) end++;
      tokens.push({
        kind: "comment",
        text: source.slice(cursor, end),
        start: cursor,
        end,
      });
      cursor = end;
      continue;
    }

    const level = longBracketLevel(source, cursor);
    if (level !== undefined) {
      const end = longBracketEnd(source, cursor, level);
      if (end === undefined) {
        diagnostics.push(diagnostic(
          source,
          path,
          "TLUA1002",
          `long string beginning at offset ${cursor} is not closed`,
          cursor,
          source.length,
        ));
        cursor = source.length;
        continue;
      }
      tokens.push({
        kind: "string",
        text: source.slice(cursor, end),
        start: cursor,
        end,
      });
      cursor = end;
      continue;
    }

    if (character === '"' || character === "'") {
      const end = scanQuotedString(source, cursor);
      if (end === undefined) {
        diagnostics.push(diagnostic(
          source,
          path,
          "TLUA1001",
          `quoted string beginning at offset ${cursor} is not closed`,
          cursor,
          Math.min(cursor + 1, source.length),
        ));
        cursor++;
        continue;
      }
      tokens.push({
        kind: "string",
        text: source.slice(cursor, end),
        start: cursor,
        end,
      });
      cursor = end;
      continue;
    }

    if (/[A-Za-z_]/u.test(character)) {
      let end = cursor + 1;
      while (end < source.length && /[A-Za-z0-9_]/u.test(source[end])) end++;
      const text = source.slice(cursor, end);
      tokens.push({
        kind: keywords.has(text) ? "keyword" : "identifier",
        text,
        start: cursor,
        end,
      });
      cursor = end;
      continue;
    }

    if (
      /\d/u.test(character) ||
      character === "." && /\d/u.test(source[cursor + 1] ?? "")
    ) {
      const end = scanNumber(source, cursor);
      tokens.push({
        kind: "number",
        text: source.slice(cursor, end),
        start: cursor,
        end,
      });
      cursor = end;
      continue;
    }

    const three = source.slice(cursor, cursor + 3);
    const two = source.slice(cursor, cursor + 2);
    const text = threeCharacterSymbols.has(three)
      ? three
      : twoCharacterSymbols.has(two)
      ? two
      : oneCharacterSymbols.has(character)
      ? character
      : undefined;
    if (text !== undefined) {
      tokens.push({
        kind: "symbol",
        text,
        start: cursor,
        end: cursor + text.length,
      });
      cursor += text.length;
      continue;
    }

    diagnostics.push(diagnostic(
      source,
      path,
      "TLUA1000",
      `unexpected character ${JSON.stringify(character)} at offset ${cursor}`,
      cursor,
      cursor + 1,
    ));
    cursor++;
  }

  tokens.push({
    kind: "eof",
    text: "",
    start: source.length,
    end: source.length,
  });
  return { tokens, diagnostics };
}
