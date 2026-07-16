async function filesBelow(
  directory: string,
  prefix = "",
): Promise<readonly string[]> {
  const files: string[] = [];
  for await (const entry of Deno.readDir(directory)) {
    const relativePath = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory) {
      files.push(
        ...await filesBelow(`${directory}/${entry.name}`, relativePath),
      );
    } else if (entry.isFile) files.push(relativePath);
  }
  return files.sort();
}

function equalBytes(left: Uint8Array, right: Uint8Array): boolean {
  return left.length === right.length &&
    left.every((byte, index) => byte === right[index]);
}

async function runDeno(arguments_: readonly string[]): Promise<void> {
  const execution = await new Deno.Command(Deno.execPath(), {
    args: arguments_,
    stdout: "inherit",
    stderr: "inherit",
  }).output();
  if (!execution.success) Deno.exit(execution.code);
}

const temporaryRoot = await Deno.makeTempDir();
const generatedDirectory = `${temporaryRoot}/generated`;
const editorQueryDirectory = `${temporaryRoot}/editor-queries`;
try {
  await runDeno([
    "run",
    "--minimum-dependency-age=0",
    "--allow-read",
    "--allow-write",
    "jsr:@mewhhaha/baba@5.1.0/cli",
    "grammar/tablua.baba",
    "--metadata",
    "grammar/baba.json",
    "--name",
    "tablua",
    "--root",
    "chunk",
    "--target",
    "wasm",
    "--out",
    generatedDirectory,
  ]);
  const treeSitterSource = `${generatedDirectory}/tablua.tree-sitter.baba`;
  await runDeno([
    "run",
    "--allow-read",
    "--allow-write",
    "tools/derive_tree_sitter_grammar.ts",
    treeSitterSource,
  ]);
  const babaTreeSitterDirectory = `${generatedDirectory}/tree-sitter-baba`;
  await runDeno([
    "run",
    "--minimum-dependency-age=0",
    "--allow-read",
    "--allow-write",
    "jsr:@mewhhaha/baba@5.1.0/cli",
    treeSitterSource,
    "--metadata",
    "grammar/tree_sitter.json",
    "--name",
    "tablua",
    "--root",
    "chunk",
    "--target",
    "tree-sitter",
    "--out",
    babaTreeSitterDirectory,
  ]);
  const treeSitterDirectory = `${generatedDirectory}/tree-sitter`;
  await runDeno([
    "run",
    "--allow-read",
    "--allow-write",
    "tools/prepare_tree_sitter.ts",
    babaTreeSitterDirectory,
    treeSitterDirectory,
    editorQueryDirectory,
  ]);
  await runDeno([
    "run",
    "--allow-read",
    "--allow-write",
    "--allow-run",
    "tools/generate_tree_sitter_parser.ts",
    treeSitterDirectory,
  ]);
  await runDeno([
    "run",
    "--allow-read",
    "--allow-write",
    "--allow-run",
    "tools/embed_assets.ts",
    generatedDirectory,
  ]);

  const expectedFiles = await filesBelow("src/generated");
  const actualFiles = await filesBelow(generatedDirectory);
  if (expectedFiles.join("\n") !== actualFiles.join("\n")) {
    throw new Error(
      "generated parser file list is stale; run `deno task generate`",
    );
  }
  for (const relativePath of expectedFiles) {
    const expected = await Deno.readFile(`src/generated/${relativePath}`);
    const actual = await Deno.readFile(`${generatedDirectory}/${relativePath}`);
    if (!equalBytes(expected, actual)) {
      throw new Error(
        `generated parser file ${relativePath} is stale; run \`deno task generate\``,
      );
    }
  }
  for (const queryName of ["highlights", "rainbows"]) {
    const expected = await Deno.readFile(
      `editors/helix/queries/tlua/${queryName}.scm`,
    );
    const actual = await Deno.readFile(
      `${editorQueryDirectory}/${queryName}.scm`,
    );
    if (!equalBytes(expected, actual)) {
      throw new Error(
        `Helix ${queryName} query is stale; run \`deno task generate\``,
      );
    }
  }
} finally {
  await Deno.remove(temporaryRoot, { recursive: true });
}
