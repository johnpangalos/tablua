import { collectErasures } from "./erase.ts";
import { positionAt } from "./source.ts";
import { scan, type Token } from "./scanner.ts";

export const semanticTokenTypes = [
  "namespace",
  "type",
  "class",
  "enum",
  "interface",
  "struct",
  "typeParameter",
  "parameter",
  "variable",
  "property",
  "enumMember",
  "event",
  "function",
  "method",
  "macro",
  "keyword",
  "modifier",
  "comment",
  "string",
  "number",
  "regexp",
  "operator",
  "decorator",
] as const;

type SemanticTokenType = typeof semanticTokenTypes[number];

const typeIndex = new Map(
  semanticTokenTypes.map((type, index) => [type, index]),
);
const typeKeywords = new Set([
  "any",
  "unknown",
  "never",
  "void",
  "boolean",
  "number",
  "string",
  "table",
  "thread",
  "userdata",
]);
const wordOperators = new Set(["and", "or", "not", "as", "is"]);
const builtInFunctions = new Set([
  "assert",
  "ipairs",
  "pairs",
  "print",
  "require",
  "select",
  "type",
]);

function isErased(
  token: Token,
  erasures: ReturnType<typeof collectErasures>,
): boolean {
  return erasures.some((span) =>
    token.start >= span.start && token.end <= span.end
  );
}

function classify(
  token: Token,
  previous: Token | undefined,
  next: Token | undefined,
  erased: boolean,
): SemanticTokenType | undefined {
  if (token.kind === "comment") return "comment";
  if (token.kind === "string") return "string";
  if (token.kind === "number") return "number";
  if (token.text === "type" && next?.text === "(") return "function";
  if (wordOperators.has(token.text)) return "operator";
  if (
    ["type", "declare", "export", "import", "extends", "from"].includes(
      token.text,
    )
  ) return "keyword";
  if (token.kind === "keyword") return "keyword";
  if (token.kind === "symbol") {
    return /^[+\-*\/%^#&~|<>=]+$/u.test(token.text) ? "operator" : undefined;
  }
  if (token.kind !== "identifier") return undefined;
  if (typeKeywords.has(token.text)) return "type";
  if (previous?.text === "type" || previous?.text === "export") return "type";
  if (previous?.text === "function") return "function";
  if (previous?.text === ".") return "property";
  if (previous?.text === ":" && !erased) return "method";
  if (next?.text === "is") return "variable";
  if (next?.text === ":" && ["(", ","].includes(previous?.text ?? "")) {
    return "parameter";
  }
  if (erased) return "type";
  if (next?.text === "(" || builtInFunctions.has(token.text)) return "function";
  return "variable";
}

interface AbsoluteSemanticToken {
  readonly line: number;
  readonly character: number;
  readonly length: number;
  readonly type: number;
}

function tokenSegments(
  source: string,
  token: Token,
  type: number,
): readonly AbsoluteSemanticToken[] {
  const segments: AbsoluteSemanticToken[] = [];
  let start = token.start;
  while (start < token.end) {
    const lineEnd = source.indexOf("\n", start);
    const end = lineEnd < 0 || lineEnd >= token.end ? token.end : lineEnd;
    if (end > start && source[end - 1] !== "\r") {
      const position = positionAt(source, start);
      segments.push({
        line: position.line - 1,
        character: position.column - 1,
        length: end - start,
        type,
      });
    } else if (end - 1 > start) {
      const position = positionAt(source, start);
      segments.push({
        line: position.line - 1,
        character: position.column - 1,
        length: end - start - 1,
        type,
      });
    }
    start = end + 1;
  }
  return segments;
}

export function semanticTokens(source: string): readonly number[] {
  const scanned = scan(source, "<semantic-tokens>");
  const tokens = scanned.tokens.filter((token) => token.kind !== "eof");
  const significant = tokens.filter((token) => token.kind !== "comment");
  const erasures = collectErasures(source, scanned.tokens);
  const absolute: AbsoluteSemanticToken[] = [];
  for (const token of tokens) {
    const significantIndex = significant.indexOf(token);
    const previous = significantIndex > 0
      ? significant[significantIndex - 1]
      : undefined;
    const next = significantIndex >= 0
      ? significant[significantIndex + 1]
      : undefined;
    const classification = classify(
      token,
      previous,
      next,
      isErased(token, erasures),
    );
    const classificationIndex = classification === undefined
      ? undefined
      : typeIndex.get(classification);
    if (classificationIndex !== undefined) {
      absolute.push(...tokenSegments(source, token, classificationIndex));
    }
  }
  absolute.sort((left, right) =>
    left.line - right.line || left.character - right.character
  );
  const encoded: number[] = [];
  let previousLine = 0;
  let previousCharacter = 0;
  for (const token of absolute) {
    const lineDelta = token.line - previousLine;
    const characterDelta = lineDelta === 0
      ? token.character - previousCharacter
      : token.character;
    encoded.push(lineDelta, characterDelta, token.length, token.type, 0);
    previousLine = token.line;
    previousCharacter = token.character;
  }
  return encoded;
}
