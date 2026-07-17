import { checkTypes } from "./checker.ts";
import {
  collectDeclarations,
  type DeclarationEnv,
  mergeDeclarations,
} from "./members.ts";
import { collectErasures, eraseSpans } from "./erase.ts";
import { diagnostic } from "./source.ts";
import { parseSource } from "./syntax.ts";
import type {
  Diagnostic,
  SourceFile,
  TranspileOptions,
  TranspileResult,
  TypeCheckFilesOptions,
  TypeCheckOptions,
  TypeCheckResult,
} from "./types.ts";

export type {
  Diagnostic,
  Position,
  SourceFile,
  SourceSpan,
  TranspileOptions,
  TranspileResult,
  TypeCheckFilesOptions,
  TypeCheckOptions,
  TypeCheckResult,
} from "./types.ts";

const defaultPath = "<input>";

export function transpile(
  source: string,
  options: TranspileOptions = {},
): TranspileResult {
  const parsed = parseSource(source, options.path ?? defaultPath);
  if (parsed.diagnostics.length > 0) {
    return { ok: false, diagnostics: parsed.diagnostics };
  }
  const lua = eraseSpans(source, collectErasures(source, parsed.tokens));
  return { ok: true, lua, diagnostics: [] };
}

function checkSource(
  source: string,
  path: string,
  ambient?: DeclarationEnv,
  // Accepted so callers can keep threading the option through; no check
  // consumes a standard library yet.
  _standardLibrary?: "lua54" | "none",
): readonly Diagnostic[] {
  const parsed = parseSource(source, path);
  if (parsed.diagnostics.length > 0) return parsed.diagnostics;
  return checkTypes(source, path, parsed.tokens, parsed.cursor, ambient);
}

export function typeCheck(
  source: string,
  options: TypeCheckOptions = {},
): TypeCheckResult {
  return {
    diagnostics: checkSource(
      source,
      options.path ?? defaultPath,
      undefined,
      options.standardLibrary,
    ),
  };
}

/**
 * Ambient declarations are project-wide: a `.d.tlua` stub only pays off if the
 * files that use it can see it. Collect them before checking any file.
 */
function ambientDeclarations(files: readonly SourceFile[]): DeclarationEnv {
  const envs: DeclarationEnv[] = [];
  for (const file of files) {
    const cursor = parseSource(file.source, file.path).cursor;
    if (cursor !== undefined) envs.push(collectDeclarations(cursor));
  }
  return mergeDeclarations(envs);
}

function normalizedPath(path: string): string {
  const parts: string[] = [];
  for (const part of path.replaceAll("\\", "/").split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return parts.join("/");
}

function directoryName(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash < 0 ? "" : path.slice(0, slash);
}

function moduleCandidates(path: string, request: string): readonly string[] {
  const base = normalizedPath(`${directoryName(path)}/${request}`);
  return [`${base}.tlua`, `${base}/init.tlua`];
}

export function typeCheckFiles(
  files: readonly SourceFile[],
  options: TypeCheckFilesOptions = {},
): TypeCheckResult {
  const diagnostics: Diagnostic[] = [];
  const byPath = new Map<string, SourceFile>();
  const ambient = ambientDeclarations(files);
  const runtimeDependencies = new Map<
    string,
    { readonly target: string; readonly start: number; readonly end: number }[]
  >();
  for (const file of files) {
    const path = normalizedPath(file.path);
    const previous = byPath.get(path);
    if (previous !== undefined) {
      diagnostics.push(diagnostic(
        file.source,
        file.path,
        "TLUA3001",
        `duplicate source path ${JSON.stringify(path)} also names ${
          JSON.stringify(previous.path)
        }`,
        0,
      ));
      continue;
    }
    byPath.set(path, file);
    diagnostics.push(
      ...checkSource(file.source, file.path, ambient, options.standardLibrary),
    );
  }

  for (const [path, file] of byPath) {
    const parsed = parseSource(file.source, file.path);
    const tokens = parsed.tokens.filter((token) => token.kind !== "comment");
    for (let index = 0; index < tokens.length - 2; index++) {
      if (tokens[index].text !== "require" || tokens[index + 1].text !== "(") {
        continue;
      }
      const requestToken = tokens[index + 2];
      if (requestToken.kind !== "string") continue;
      const request = requestToken.text.slice(1, -1);
      if (!request.startsWith("./") && !request.startsWith("../")) continue;
      const target = moduleCandidates(path, request).find((candidate) =>
        byPath.has(candidate)
      );
      if (target !== undefined) {
        const dependencies = runtimeDependencies.get(path) ?? [];
        dependencies.push({
          target,
          start: requestToken.start,
          end: requestToken.end,
        });
        runtimeDependencies.set(path, dependencies);
        continue;
      }
      diagnostics.push(diagnostic(
        file.source,
        file.path,
        "TLUA3002",
        `relative module ${JSON.stringify(request)} from ${
          JSON.stringify(file.path)
        } was not found`,
        requestToken.start,
        requestToken.end,
      ));
    }
  }

  const states = new Map<string, "visiting" | "visited">();
  const stack: string[] = [];
  const reportedCycles = new Set<string>();
  function visit(path: string): void {
    states.set(path, "visiting");
    stack.push(path);
    for (const dependency of runtimeDependencies.get(path) ?? []) {
      if (states.get(dependency.target) === "visiting") {
        const cycleStart = stack.indexOf(dependency.target);
        const cycle = [...stack.slice(cycleStart), dependency.target];
        const cycleKey = [...new Set(cycle)].sort().join("\0");
        if (!reportedCycles.has(cycleKey)) {
          const file = byPath.get(path)!;
          diagnostics.push(diagnostic(
            file.source,
            file.path,
            "TLUA3003",
            `cyclic runtime require: ${
              cycle.map((entry) => JSON.stringify(entry)).join(" -> ")
            }`,
            dependency.start,
            dependency.end,
          ));
          reportedCycles.add(cycleKey);
        }
      } else if (states.get(dependency.target) === undefined) {
        visit(dependency.target);
      }
    }
    stack.pop();
    states.set(path, "visited");
  }
  for (const path of byPath.keys()) {
    if (states.get(path) === undefined) visit(path);
  }
  return { diagnostics };
}
