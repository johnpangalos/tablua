const outputPath = Deno.args[0] ?? "src/generated/tablua.tree-sitter.baba";
const source = await Deno.readTextFile("grammar/tablua.baba");
const stringRule = "string_literal = STRING ;";
if (source.split(stringRule).length !== 2) {
  throw new Error(
    `grammar/tablua.baba must contain exactly one ${
      JSON.stringify(stringRule)
    }`,
  );
}
const chunkRule = "chunk = block? ;";
if (source.split(chunkRule).length !== 2) {
  throw new Error(
    `grammar/tablua.baba must contain exactly one ${JSON.stringify(chunkRule)}`,
  );
}
await Deno.writeTextFile(
  outputPath,
  source
    .replace(stringRule, "string_literal = STRING | LONG_STRING ;")
    .replace(chunkRule, "chunk = block ;"),
);
