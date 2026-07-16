import { scan, type Token } from "./scanner.ts";

export interface HoverInformation {
  readonly expression: string;
  readonly type: string;
  readonly documentation?: string;
  readonly start: number;
  readonly end: number;
}

interface SymbolInformation extends HoverInformation {
  readonly name: string;
}

const builtins = new Map<string, Omit<SymbolInformation, "name">>([
  ["print", {
    expression: "function print(...: any): void",
    type: "(...: any) => void",
    documentation:
      "Receives any number of arguments and prints their values to standard output.",
    start: 0,
    end: 0,
  }],
  ["type", {
    expression: "function type(value: any): string",
    type: "(value: any) => string",
    documentation: "Returns the Lua type name of `value` as a string.",
    start: 0,
    end: 0,
  }],
  ["ipairs", {
    expression: "function ipairs(value: any): any",
    type: "(value: any) => any",
    documentation: "Iterates over consecutive integer keys beginning at 1.",
    start: 0,
    end: 0,
  }],
  ["pairs", {
    expression: "function pairs(value: any): any",
    type: "(value: any) => any",
    documentation: "Iterates over all keys in a table.",
    start: 0,
    end: 0,
  }],
  ["require", {
    expression: "function require(module: string): any",
    type: "(module: string) => any",
    documentation:
      "Loads a module and returns the value produced by that module.",
    start: 0,
    end: 0,
  }],
]);

function documentationBefore(
  source: string,
  offset: number,
): string | undefined {
  const precedingLines = source.slice(0, offset).replace(/[\r\n]+$/u, "");
  const lines = precedingLines.split(/\r?\n/u);
  const documentation: string[] = [];
  for (let index = lines.length - 1; index >= 0; index--) {
    const match = lines[index].match(/^\s*---\s?(.*)$/u);
    if (match === null) break;
    documentation.unshift(match[1]);
  }
  const text = documentation.join("\n").trim();
  return text === "" ? undefined : text;
}

function inferredType(expression: string): string {
  const trimmed = expression.trim();
  if (/^["']/u.test(trimmed)) return "string";
  if (/^(?:\d|\.\d)/u.test(trimmed)) return "number";
  if (/^(?:true|false)\b/u.test(trimmed)) return "boolean";
  if (/^nil\b/u.test(trimmed)) return "nil";
  if (/^\{/u.test(trimmed)) return "{ [key: any]: any }";
  if (/^function\b/u.test(trimmed)) return "(...: any) => any";
  return "any";
}

function tokenNamed(
  tokens: readonly Token[],
  name: string,
  start: number,
  end: number,
): Token | undefined {
  return tokens.find((token) =>
    token.text === name && token.start >= start && token.end <= end
  );
}

function symbolsIn(source: string): readonly SymbolInformation[] {
  const tokens = scan(source, "<hover>").tokens;
  const symbols: SymbolInformation[] = [];
  let lineStart = 0;
  for (const line of source.split(/(?<=\n)/u)) {
    const text = line.replace(/[\r\n]+$/u, "");
    const lineEnd = lineStart + text.length;
    const documentation = documentationBefore(source, lineStart);

    const local = text.match(
      /^\s*local\s+([A-Za-z_]\w*)\s*(?::\s*(.+?))?\s*=\s*(.+)$/u,
    );
    if (local !== null) {
      const token = tokenNamed(tokens, local[1], lineStart, lineEnd);
      if (token !== undefined) {
        symbols.push({
          name: local[1],
          expression: text.trim(),
          type: local[2]?.trim() ?? inferredType(local[3]),
          documentation,
          start: token.start,
          end: token.end,
        });
      }
    }

    const alias = text.match(
      /^\s*(?:export\s+)?type\s+([A-Za-z_]\w*)(?:<[^>]+>)?\s*=\s*(.+)$/u,
    );
    if (alias !== null) {
      const token = tokenNamed(tokens, alias[1], lineStart, lineEnd);
      if (token !== undefined) {
        symbols.push({
          name: alias[1],
          expression: text.trim(),
          type: alias[2].trim(),
          documentation,
          start: token.start,
          end: token.end,
        });
      }
    }

    const functionDeclaration = text.match(
      /^\s*(?:local\s+)?function\s+([A-Za-z_]\w*)(<[^>]+>)?\s*\((.*)\)\s*(?::\s*(.+))?$/u,
    );
    if (functionDeclaration !== null) {
      const token = tokenNamed(
        tokens,
        functionDeclaration[1],
        lineStart,
        lineEnd,
      );
      if (token !== undefined) {
        const generic = functionDeclaration[2] ?? "";
        const parameters = functionDeclaration[3].trim();
        const result = functionDeclaration[4]?.trim() ?? "any";
        symbols.push({
          name: functionDeclaration[1],
          expression: text.trim(),
          type: `${generic}(${parameters}) => ${result}`,
          documentation,
          start: token.start,
          end: token.end,
        });
        for (const parameter of parameters.split(",")) {
          const match = parameter.trim().match(
            /^([A-Za-z_]\w*)\??\s*(?::\s*(.+))?$/u,
          );
          if (match === null) continue;
          const parameterToken = tokenNamed(
            tokens,
            match[1],
            token.end,
            lineEnd,
          );
          if (parameterToken === undefined) continue;
          symbols.push({
            name: match[1],
            expression: parameter.trim(),
            type: match[2]?.trim() ?? "any",
            start: parameterToken.start,
            end: parameterToken.end,
          });
        }
      }
    }

    const declaredValue = text.match(
      /^\s*declare\s+const\s+([A-Za-z_]\w*)\s*:\s*(.+)$/u,
    );
    if (declaredValue !== null) {
      const token = tokenNamed(tokens, declaredValue[1], lineStart, lineEnd);
      if (token !== undefined) {
        symbols.push({
          name: declaredValue[1],
          expression: text.trim(),
          type: declaredValue[2].trim(),
          documentation,
          start: token.start,
          end: token.end,
        });
      }
    }
    lineStart += line.length;
  }
  return symbols;
}

export function hoverAt(
  source: string,
  offset: number,
): HoverInformation | undefined {
  const tokens = scan(source, "<hover>").tokens;
  const token = tokens.find((candidate) =>
    candidate.start <= offset && offset < candidate.end
  );
  if (token?.kind !== "identifier" && token?.kind !== "keyword") {
    return undefined;
  }
  const symbols = symbolsIn(source).filter((symbol) =>
    symbol.name === token.text
  );
  const preceding = symbols.filter((symbol) => symbol.start <= token.start).at(
    -1,
  );
  const symbol = preceding ?? symbols[0];
  if (symbol !== undefined) return symbol;
  const builtin = builtins.get(token.text);
  return builtin === undefined
    ? undefined
    : { ...builtin, start: token.start, end: token.end };
}

export function hoverMarkdown(hover: HoverInformation): string {
  const blocks = [
    `\`\`\`tlua\n${hover.expression}\n\`\`\``,
    `\`\`\`tlua\n${hover.type}\n\`\`\``,
  ];
  if (hover.documentation !== undefined) blocks.push(hover.documentation);
  return blocks.join("\n\n");
}
