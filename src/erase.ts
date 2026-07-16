import type { Token } from "./scanner.ts";

export interface ErasureSpan {
  readonly start: number;
  readonly end: number;
}

const typeStarts = new Set([
  "(",
  "[",
  "{",
  "any",
  "boolean",
  "false",
  "function",
  "never",
  "nil",
  "number",
  "string",
  "true",
  "unknown",
  "void",
]);

function isLineBreak(source: string, left: Token, right: Token): boolean {
  return /[\r\n]/u.test(source.slice(left.end, right.start));
}

function declarationEnd(
  source: string,
  tokens: readonly Token[],
  start: number,
): number {
  let round = 0;
  let square = 0;
  let curly = 0;
  let angle = 0;
  for (let index = start; index < tokens.length - 1; index++) {
    const token = tokens[index];
    if (token.text === "(") round++;
    if (token.text === ")") round--;
    if (token.text === "[") square++;
    if (token.text === "]") square--;
    if (token.text === "{") curly++;
    if (token.text === "}") curly--;
    if (token.text === "<") angle++;
    if (token.text === ">" && angle > 0) angle--;
    const atTopLevel = round === 0 && square === 0 && curly === 0 &&
      angle === 0;
    if (atTopLevel && token.text === ";") return token.end;
    const next = tokens[index + 1];
    if (atTopLevel && isLineBreak(source, token, next)) return token.end;
  }
  return source.length;
}

function isTypeDeclaration(tokens: readonly Token[], index: number): boolean {
  const token = tokens[index];
  if (token.text === "type") {
    return tokens[index + 1]?.kind === "identifier" &&
      tokens.slice(index + 1, index + 10).some((candidate) =>
        candidate.text === "="
      );
  }
  if (token.text === "export" && tokens[index + 1]?.text === "type") {
    return true;
  }
  if (token.text === "import" && tokens[index + 1]?.text === "type") {
    return true;
  }
  return token.text === "declare" &&
    ["const", "function"].includes(tokens[index + 1]?.text ?? "");
}

function typeEnd(
  source: string,
  tokens: readonly Token[],
  start: number,
): number {
  let round = 0;
  let square = 0;
  let curly = 0;
  let angle = 0;
  let last = tokens[start];
  for (let index = start; index < tokens.length; index++) {
    const token = tokens[index];
    const atTopLevel = round === 0 && square === 0 && curly === 0 &&
      angle === 0;
    if (
      atTopLevel && index > start &&
      isLineBreak(source, tokens[index - 1], token)
    ) break;
    if (
      atTopLevel && index > start && (
        [",", "=", ";"].includes(token.text) ||
        ["do", "in", "then", "end", "elseif", "else"].includes(token.text) ||
        ["+", "-", "*", "/", "//", "%", "^", "#", "==", "~=", "<=", ">=", ".."]
          .includes(token.text) ||
        token.text === ")"
      )
    ) break;
    if (token.text === "(") round++;
    if (token.text === ")") round--;
    if (token.text === "[") square++;
    if (token.text === "]") square--;
    if (token.text === "{") curly++;
    if (token.text === "}") curly--;
    if (token.text === "<") angle++;
    if (token.text === ">" && angle > 0) angle--;
    last = token;
  }
  return last.end;
}

function isTypeStart(token: Token | undefined): boolean {
  return token !== undefined &&
    (token.kind === "identifier" || token.kind === "string" ||
      token.kind === "number" || typeStarts.has(token.text));
}

function genericEnd(
  tokens: readonly Token[],
  start: number,
): number | undefined {
  if (tokens[start]?.text !== "<") return undefined;
  let depth = 0;
  for (let index = start; index < tokens.length; index++) {
    if (tokens[index].text === "<") depth++;
    if (tokens[index].text === ">") depth--;
    if (depth === 0) return tokens[index].end;
  }
  return undefined;
}

function inTypedBinding(tokens: readonly Token[], colonIndex: number): boolean {
  const immediatePrevious = tokens[colonIndex - 1];
  const previous = immediatePrevious?.text === "?"
    ? tokens[colonIndex - 2]
    : immediatePrevious;
  if (previous?.kind !== "identifier" && previous?.text !== "...") return false;
  let parenthesisDepth = 0;
  let insideParameterList = false;
  for (let index = colonIndex - 1; index >= 0; index--) {
    const text = tokens[index].text;
    if (text === ")") parenthesisDepth++;
    if (text === "(") {
      if (parenthesisDepth > 0) parenthesisDepth--;
      else insideParameterList = true;
    }
    if (text === "local" || text === "for") return true;
    if (text === "function") return insideParameterList;
    if (["=", ";", "end", "then", "do", "return"].includes(text)) return false;
  }
  return false;
}

function mergeSpans(spans: readonly ErasureSpan[]): readonly ErasureSpan[] {
  const sorted = [...spans].sort((left, right) => left.start - right.start);
  const merged: ErasureSpan[] = [];
  for (const span of sorted) {
    const previous = merged.at(-1);
    if (previous === undefined || span.start > previous.end) {
      merged.push(span);
    } else if (span.end > previous.end) {
      merged[merged.length - 1] = { start: previous.start, end: span.end };
    }
  }
  return merged;
}

export function collectErasures(
  source: string,
  allTokens: readonly Token[],
): readonly ErasureSpan[] {
  const tokens = allTokens.filter((token) =>
    token.kind !== "comment" && token.kind !== "eof"
  );
  const spans: ErasureSpan[] = [];

  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (isTypeDeclaration(tokens, index)) {
      const end = declarationEnd(source, tokens, index);
      spans.push({ start: token.start, end });
      while (index + 1 < tokens.length && tokens[index + 1].start < end) {
        index++;
      }
      continue;
    }

    if (token.text === "::" && tokens[index + 1]?.text === "<") {
      const end = genericEnd(tokens, index + 1);
      if (end !== undefined) spans.push({ start: token.start, end });
      continue;
    }

    if (token.text === "<" && tokens[index - 1]?.kind === "identifier") {
      const end = genericEnd(tokens, index);
      const following = tokens.find((candidate) =>
        candidate.start >= (end ?? Number.MAX_SAFE_INTEGER)
      );
      if (end !== undefined && following?.text === "(") {
        spans.push({ start: token.start, end });
      }
      continue;
    }

    if (token.text === ":" && isTypeStart(tokens[index + 1])) {
      const previous = tokens[index - 1];
      const followsParameters = previous?.text === ")";
      const isMethod = tokens[index + 1]?.kind === "identifier" &&
        tokens[index + 2]?.text === "(";
      if (!isMethod && (inTypedBinding(tokens, index) || followsParameters)) {
        spans.push({
          start: token.start,
          end: typeEnd(source, tokens, index + 1),
        });
      }
      continue;
    }

    if (
      token.text === "?" && tokens[index - 1]?.kind === "identifier" &&
      [":", ",", ")"].includes(tokens[index + 1]?.text ?? "")
    ) {
      spans.push({ start: token.start, end: token.end });
      continue;
    }

    if (
      token.text === "as" && token.kind === "identifier" &&
      isTypeStart(tokens[index + 1])
    ) {
      const previous = tokens[index - 1];
      if (
        previous !== undefined &&
        ![".", ":", "local", "function"].includes(previous.text)
      ) {
        spans.push({
          start: token.start,
          end: typeEnd(source, tokens, index + 1),
        });
      }
    }
  }
  return mergeSpans(spans);
}

export function eraseSpans(
  source: string,
  spans: readonly ErasureSpan[],
): string {
  const characters = source.split("");
  for (const span of spans) {
    for (let index = span.start; index < span.end; index++) {
      if (characters[index] !== "\n" && characters[index] !== "\r") {
        characters[index] = " ";
      }
    }
  }
  return characters.join("");
}
