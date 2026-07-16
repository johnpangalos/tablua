const generatedDirectory = Deno.args[0] ?? "src/generated/tree-sitter";
const version = await new Deno.Command("tree-sitter", {
  args: ["--version"],
  stdout: "piped",
  stderr: "piped",
}).output();
const versionText = new TextDecoder().decode(version.stdout).trim();
if (!version.success || versionText !== "tree-sitter 0.26.3") {
  throw new Error(
    `Tree-sitter generation requires tree-sitter 0.26.3, received ${
      JSON.stringify(versionText)
    }`,
  );
}
const generation = await new Deno.Command("tree-sitter", {
  args: ["generate", "--abi", "14", "--js-runtime", "native"],
  cwd: generatedDirectory,
  stdout: "inherit",
  stderr: "inherit",
}).output();
if (!generation.success) Deno.exit(generation.code);
