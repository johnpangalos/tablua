#!/usr/bin/env -S deno run --allow-read --allow-write

import { transpile, typeCheckFiles } from "./mod.ts";
import type { Diagnostic, SourceFile } from "./types.ts";

interface ParsedArguments {
  readonly command: "check" | "transpile";
  readonly input: string;
  readonly standardLibrary: "lua54" | "none";
  readonly outputDirectory?: string;
}

function usage(): string {
  return "usage: tablua check <file-or-directory> [--stdlib lua54|none]\n" +
    "       tablua transpile <file-or-directory> [--out-dir DIR]";
}

function parseArguments(arguments_: readonly string[]): ParsedArguments {
  const command = arguments_[0];
  const input = arguments_[1];
  if ((command !== "check" && command !== "transpile") || input === undefined) {
    throw new Error(usage());
  }
  let standardLibrary: "lua54" | "none" = "lua54";
  let outputDirectory: string | undefined;
  for (let index = 2; index < arguments_.length; index++) {
    const argument = arguments_[index];
    if (argument === "--stdlib") {
      const value = arguments_[++index];
      if (value !== "lua54" && value !== "none") {
        throw new Error(
          `--stdlib requires lua54 or none, received ${JSON.stringify(value)}`,
        );
      }
      standardLibrary = value;
    } else if (argument === "--out-dir") {
      outputDirectory = arguments_[++index];
      if (outputDirectory === undefined) {
        throw new Error("--out-dir requires a directory path");
      }
    } else {
      throw new Error(
        `unknown argument ${JSON.stringify(argument)}\n${usage()}`,
      );
    }
  }
  if (command === "check" && outputDirectory !== undefined) {
    throw new Error("--out-dir is only valid with transpile");
  }
  if (command === "transpile" && arguments_.includes("--stdlib")) {
    throw new Error("--stdlib is only valid with check");
  }
  return { command, input, standardLibrary, outputDirectory };
}

function joinPath(left: string, right: string): string {
  return `${left.replace(/[\\/]$/u, "")}/${right}`;
}

function relativePath(root: string, path: string): string {
  return path.slice(root.replace(/[\\/]$/u, "").length + 1);
}

async function discover(directory: string): Promise<readonly string[]> {
  const paths: string[] = [];
  for await (const entry of Deno.readDir(directory)) {
    const path = joinPath(directory, entry.name);
    if (entry.isDirectory) paths.push(...await discover(path));
    else if (entry.isFile && entry.name.endsWith(".tlua")) paths.push(path);
  }
  return paths.sort();
}

async function readSources(
  paths: readonly string[],
): Promise<readonly SourceFile[]> {
  return await Promise.all(paths.map(async (path) => ({
    path,
    source: await Deno.readTextFile(path),
  })));
}

function printDiagnostics(diagnostics: readonly Diagnostic[]): void {
  for (const diagnostic of diagnostics) {
    const { line, column } = diagnostic.span.startPosition;
    console.error(
      `${diagnostic.path}:${line}:${column} ${diagnostic.code} ${diagnostic.message}`,
    );
  }
}

function outputPath(outputDirectory: string, relativeInput: string): string {
  return joinPath(outputDirectory, relativeInput.replace(/\.tlua$/u, ".lua"));
}

async function check(
  arguments_: ParsedArguments,
  paths: readonly string[],
): Promise<number> {
  const files = await readSources(paths);
  const result = typeCheckFiles(files, {
    standardLibrary: arguments_.standardLibrary,
  });
  printDiagnostics(result.diagnostics);
  return result.diagnostics.length === 0 ? 0 : 1;
}

async function transpilePaths(
  arguments_: ParsedArguments,
  inputIsDirectory: boolean,
  paths: readonly string[],
): Promise<number> {
  const runtimePaths = paths.filter((path) => !path.endsWith(".d.tlua"));
  const files = await readSources(runtimePaths);
  const outputs: { readonly path: string; readonly lua: string }[] = [];
  const diagnostics: Diagnostic[] = [];
  for (const file of files) {
    const result = transpile(file.source, { path: file.path });
    if (!result.ok) {
      diagnostics.push(...result.diagnostics);
      continue;
    }
    const relative = inputIsDirectory
      ? relativePath(arguments_.input, file.path)
      : file.path.split(/[\\/]/u).at(-1)!;
    outputs.push({
      path: arguments_.outputDirectory === undefined
        ? ""
        : outputPath(arguments_.outputDirectory, relative),
      lua: result.lua,
    });
  }
  if (diagnostics.length > 0) {
    printDiagnostics(diagnostics);
    return 1;
  }
  if (!inputIsDirectory && arguments_.outputDirectory === undefined) {
    if (outputs[0] !== undefined) {
      await Deno.stdout.write(new TextEncoder().encode(outputs[0].lua));
    }
    return 0;
  }
  const outputPaths = new Set<string>();
  for (const output of outputs) {
    if (outputPaths.has(output.path)) {
      console.error(
        `${output.path}:1:1 TLUA4001 multiple inputs map to this output path`,
      );
      return 1;
    }
    outputPaths.add(output.path);
  }
  for (const output of outputs) {
    const slash = Math.max(
      output.path.lastIndexOf("/"),
      output.path.lastIndexOf("\\"),
    );
    await Deno.mkdir(output.path.slice(0, slash), { recursive: true });
    await Deno.writeTextFile(output.path, output.lua);
  }
  return 0;
}

export async function runCli(arguments_: readonly string[]): Promise<number> {
  try {
    const parsed = parseArguments(arguments_);
    const inputStat = await Deno.stat(parsed.input);
    const paths = inputStat.isDirectory
      ? await discover(parsed.input)
      : [parsed.input];
    if (
      inputStat.isDirectory && parsed.command === "transpile" &&
      parsed.outputDirectory === undefined
    ) {
      throw new Error("directory transpilation requires --out-dir");
    }
    return parsed.command === "check"
      ? await check(parsed, paths)
      : await transpilePaths(parsed, inputStat.isDirectory, paths);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`tablua: ${message}`);
    return 1;
  }
}

if (import.meta.main) Deno.exit(await runCli(Deno.args));
