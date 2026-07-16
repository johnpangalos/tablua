import { diagnostic } from "./source.ts";
import { checkMembers, type DeclarationEnv } from "./members.ts";
import type { SyntaxCursor } from "./generated/wasm/mod.ts";
import type { Token } from "./scanner.ts";
import type { Diagnostic } from "./types.ts";

type SimpleType = "boolean" | "nil" | "number" | "string" | "unknown";

interface FunctionArity {
  readonly minimum: number;
  readonly maximum?: number;
}

function literalType(token: Token | undefined): SimpleType | undefined {
  if (token?.kind === "number") return "number";
  if (token?.kind === "string") return "string";
  if (token?.text === "true" || token?.text === "false") return "boolean";
  if (token?.text === "nil") return "nil";
  return undefined;
}

function annotationName(
  tokens: readonly Token[],
  colonIndex: number,
): SimpleType {
  const name = tokens[colonIndex + 1]?.text;
  return ["boolean", "nil", "number", "string"].includes(name ?? "")
    ? name as SimpleType
    : "unknown";
}

function closingTokenIndex(
  tokens: readonly Token[],
  start: number,
  opening: string,
  closing: string,
): number | undefined {
  let depth = 0;
  for (let index = start; index < tokens.length; index++) {
    if (tokens[index].text === opening) depth++;
    if (tokens[index].text === closing) depth--;
    if (depth === 0) return index;
  }
  return undefined;
}

function parameterArity(
  tokens: readonly Token[],
  start: number,
  end: number,
): FunctionArity {
  let minimum = 0;
  let maximum = 0;
  let segmentStart = start;
  for (let index = start; index <= end; index++) {
    if (index < end && tokens[index].text !== ",") continue;
    const segment = tokens.slice(segmentStart, index);
    segmentStart = index + 1;
    if (segment.length === 0) continue;
    if (segment.some((token) => token.text === "...")) return { minimum };
    maximum++;
    if (!segment.some((token) => token.text === "?")) minimum++;
  }
  return { minimum, maximum };
}

function collectFunctionArities(
  tokens: readonly Token[],
): ReadonlyMap<string, FunctionArity> {
  const arities = new Map<string, FunctionArity>();
  for (let index = 0; index < tokens.length - 2; index++) {
    if (
      tokens[index].text !== "function" ||
      tokens[index + 1]?.kind !== "identifier"
    ) continue;
    const name = tokens[index + 1].text;
    let openingIndex = index + 2;
    if (tokens[openingIndex]?.text === "<") {
      const genericEnd = closingTokenIndex(tokens, openingIndex, "<", ">");
      if (genericEnd === undefined) continue;
      openingIndex = genericEnd + 1;
    }
    if (tokens[openingIndex]?.text !== "(") continue;
    const closingIndex = closingTokenIndex(tokens, openingIndex, "(", ")");
    if (closingIndex === undefined) continue;
    arities.set(name, parameterArity(tokens, openingIndex + 1, closingIndex));
  }
  return arities;
}

function argumentCount(
  tokens: readonly Token[],
  openingIndex: number,
  closingIndex: number,
): number {
  if (closingIndex === openingIndex + 1) return 0;
  let count = 1;
  let round = 0;
  let square = 0;
  let curly = 0;
  for (let index = openingIndex + 1; index < closingIndex; index++) {
    const text = tokens[index].text;
    if (text === "(") round++;
    if (text === ")") round--;
    if (text === "[") square++;
    if (text === "]") square--;
    if (text === "{") curly++;
    if (text === "}") curly--;
    if (text === "," && round === 0 && square === 0 && curly === 0) count++;
  }
  return count;
}

export function checkTypes(
  source: string,
  path: string,
  allTokens: readonly Token[],
  cursor?: SyntaxCursor,
  ambient?: DeclarationEnv,
): readonly Diagnostic[] {
  const tokens = allTokens.filter((token) =>
    token.kind !== "comment" && token.kind !== "eof"
  );
  const diagnostics: Diagnostic[] = [];
  for (let index = 0; index < tokens.length; index++) {
    if (
      tokens[index].text !== "local" || tokens[index + 1]?.kind !== "identifier"
    ) continue;
    const name = tokens[index + 1];
    if (tokens[index + 2]?.text !== ":") continue;
    const expected = annotationName(tokens, index + 2);
    let equalsIndex = index + 3;
    while (
      equalsIndex < tokens.length && tokens[equalsIndex].text !== "=" &&
      tokens[equalsIndex].text !== ";"
    ) {
      equalsIndex++;
    }
    if (tokens[equalsIndex]?.text !== "=") continue;
    const actual = literalType(tokens[equalsIndex + 1]);
    if (actual === undefined || expected === "unknown" || actual === expected) {
      continue;
    }
    diagnostics.push(diagnostic(
      source,
      path,
      "TLUA2001",
      `local ${
        JSON.stringify(name.text)
      } has type ${expected}, but its initializer has type ${actual}`,
      tokens[equalsIndex + 1].start,
      tokens[equalsIndex + 1].end,
    ));
  }
  const functionArities = collectFunctionArities(tokens);
  for (let index = 0; index < tokens.length - 1; index++) {
    const token = tokens[index];
    const arity = functionArities.get(token.text);
    if (arity === undefined || tokens[index - 1]?.text === "function") continue;
    let openingIndex = index + 1;
    if (
      tokens[openingIndex]?.text === "::" &&
      tokens[openingIndex + 1]?.text === "<"
    ) {
      const genericEnd = closingTokenIndex(tokens, openingIndex + 1, "<", ">");
      if (genericEnd === undefined) continue;
      openingIndex = genericEnd + 1;
    }
    if (tokens[openingIndex]?.text !== "(") continue;
    const closingIndex = closingTokenIndex(tokens, openingIndex, "(", ")");
    if (closingIndex === undefined) continue;
    const actual = argumentCount(tokens, openingIndex, closingIndex);
    if (
      actual >= arity.minimum &&
      (arity.maximum === undefined || actual <= arity.maximum)
    ) {
      continue;
    }
    const expected = arity.maximum === undefined
      ? `at least ${arity.minimum}`
      : arity.minimum === arity.maximum
      ? `${arity.minimum}`
      : `${arity.minimum} to ${arity.maximum}`;
    diagnostics.push(diagnostic(
      source,
      path,
      "TLUA2002",
      `function ${
        JSON.stringify(token.text)
      } expects ${expected} arguments, but received ${actual}`,
      token.start,
      tokens[closingIndex].end,
    ));
    index = closingIndex;
  }
  if (cursor !== undefined) {
    diagnostics.push(...checkMembers(source, path, cursor, ambient));
  }
  return diagnostics;
}
