const babaDirectory = Deno.args[0] ?? "src/generated/tree-sitter-baba";
const generatedDirectory = Deno.args[1] ?? "src/generated/tree-sitter";
const queryDirectory = Deno.args[2] ?? "editors/helix/queries/tlua";
const babaGrammarPath = `${babaDirectory}/grammar.js`;
const generatedGrammarPath = `${generatedDirectory}/grammar.js`;
const grammar = await Deno.readTextFile(babaGrammarPath);
const rootRule = "    source_file: $ => $.chunk,";
if (grammar.split(rootRule).length !== 2) {
  throw new Error(
    `Baba Tree-sitter grammar ${babaGrammarPath} must contain exactly one ${
      JSON.stringify(rootRule)
    }`,
  );
}
const indexSignature = 'field("IDENTIFIER", $.type_expression)';
if (grammar.split(indexSignature).length !== 2) {
  throw new Error(
    `Baba Tree-sitter grammar ${babaGrammarPath} must contain exactly one ${
      JSON.stringify(indexSignature)
    }`,
  );
}

await Deno.mkdir(`${generatedDirectory}/queries`, { recursive: true });
await Deno.mkdir(`${generatedDirectory}/src`, { recursive: true });
await Deno.writeTextFile(
  generatedGrammarPath,
  grammar
    .replace(rootRule, "    source_file: $ => optional($.chunk),")
    .replace(
      indexSignature,
      'seq($.IDENTIFIER, ":", $.type_expression)',
    ),
);
await Deno.copyFile(
  "grammar/tree_sitter_scanner.c",
  `${generatedDirectory}/src/scanner.c`,
);
await Deno.mkdir(queryDirectory, { recursive: true });
for (const queryName of ["highlights", "rainbows"]) {
  const sourcePath = `${babaDirectory}/queries/generated-${queryName}.scm`;
  const query = `${(await Deno.readTextFile(sourcePath)).trimEnd()}\n`;
  await Deno.writeTextFile(
    `${generatedDirectory}/queries/${queryName}.scm`,
    query,
  );
  await Deno.writeTextFile(`${queryDirectory}/${queryName}.scm`, query);
}

for (
  const stalePath of [
    `${generatedDirectory}/.baba-manifest.json`,
    `${generatedDirectory}/scanner.c`,
    `${generatedDirectory}/queries/generated-highlights.scm`,
    `${generatedDirectory}/queries/generated-rainbows.scm`,
  ]
) {
  try {
    await Deno.remove(stalePath);
  } catch (error) {
    if (!(error instanceof Deno.errors.NotFound)) throw error;
  }
}
