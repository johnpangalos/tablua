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

const temporaryRoot = await Deno.makeTempDir();
const generatedDirectory = `${temporaryRoot}/generated`;
try {
  const generation = await new Deno.Command(Deno.execPath(), {
    args: [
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
      "--out",
      generatedDirectory,
    ],
    stdout: "inherit",
    stderr: "inherit",
  }).output();
  if (!generation.success) Deno.exit(generation.code);

  const embedding = await new Deno.Command(Deno.execPath(), {
    args: [
      "run",
      "--allow-read",
      "--allow-write",
      "--allow-run",
      "tools/embed_assets.ts",
      generatedDirectory,
    ],
    stdout: "inherit",
    stderr: "inherit",
  }).output();
  if (!embedding.success) Deno.exit(embedding.code);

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
} finally {
  await Deno.remove(temporaryRoot, { recursive: true });
}
