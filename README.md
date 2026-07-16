# tablua

`tablua`—a misspelling of _tabula rasa_—is a gradually typed Lua 5.4 checker and
type-erasing transpiler for Deno. Source files use the `.tlua` extension; the
emitted Lua has no added runtime behavior.

The parser is generated with exactly
[`@mewhhaha/baba@5.1.0`](https://jsr.io/@mewhhaha/baba/5.1.0). Its Wasm and
parse plan are embedded in the library, so the synchronous public API does not
need filesystem access.

## Run it

Deno is the only requirement. From this checkout:

```sh
deno run --allow-read src/cli.ts check examples/all_types.tlua
deno run --allow-read src/cli.ts transpile examples/all_types.tlua
```

The second command writes Lua to stdout. Redirect it to a file when needed:

```sh
deno run --allow-read src/cli.ts transpile program.tlua > program.lua
```

Checking a directory recursively includes ordinary `.tlua` files and ambient
`.d.tlua` declarations:

```sh
deno run --allow-read src/cli.ts check src
deno run --allow-read src/cli.ts check src --stdlib none
```

Directory transpilation requires an output directory. It skips `.d.tlua` files,
preserves the relative tree, validates every input before writing, and writes
nothing if any input has a syntax error or two inputs collide:

```sh
deno run --allow-read --allow-write src/cli.ts \
  transpile src --out-dir build
```

Diagnostics have the form `path:line:column code message`. Both commands exit
nonzero on failure.

## Type syntax

[examples/all_types.tlua](examples/all_types.tlua) is a type-checkable tour of
the supported syntax. It includes:

- primitive, literal, union, intersection, optional, `any`, `unknown`, and
  `never` types;
- arrays, tuples, multiple-return packs, structural objects, optional fields,
  and index signatures;
- typed locals, parameters, returns, varargs, and loop variables;
- function types, generic aliases and functions, constraints, inferred calls,
  and explicit `name::<Type>(value)` calls;
- assertions, return predicates, exported aliases, and ambient declarations.

Check the whole example with:

```sh
deno run --allow-read src/cli.ts check examples/all_types.tlua
```

The checker currently covers syntax, local literal assignment compatibility,
function call arity, duplicate project paths, missing relative modules, and
runtime `require` cycles. The example documents the accepted language surface;
deeper structural inference and control-flow narrowing are still incomplete.

## Library

The library exports immutable source, span, position, diagnostic, check-result,
and transpile-result types alongside three synchronous functions:

```ts
import { transpile, typeCheck, typeCheckFiles } from "./src/mod.ts";

const checked = typeCheck("local answer: number = 42", {
  path: "answer.tlua",
  standardLibrary: "lua54",
});

const project = typeCheckFiles([
  { path: "answer.tlua", source: "return 42" },
]);

const emitted = transpile("local answer: number = 42");
if (emitted.ok) console.log(emitted.lua);
```

Expected syntax and type failures are returned as diagnostics rather than
thrown. `transpile` checks syntax only: type errors do not block emission.

Type-only characters are replaced with whitespace. The output keeps the source's
UTF-16 length and line endings, and every executable character keeps its
original offset. Comments and strings are left untouched.

## Language server

Start the stdio LSP with:

```sh
deno run src/lsp.ts
```

It publishes diagnostics and semantic tokens and supplies hover information for
local values, parameters, functions, type aliases, ambient constants, and
selected Lua built-ins. A contiguous `---` comment immediately above a
declaration becomes its hover documentation. Hover Markdown contains the whole
declaration followed by its type:

````md
```tlua
local answer: number = 42
```

```tlua
number
```

The answer to everything.
````

### Helix

Add this to `~/.config/helix/languages.toml`, replacing `/path/to/tablua` with
this checkout's absolute path:

```toml
[language-server.tablua]
command = "deno"
args = ["run", "/path/to/tablua/src/lsp.ts"]

[[language]]
name = "tlua"
language-id = "tlua"
scope = "source.tlua"
injection-regex = "^tlua$"
file-types = ["tlua"]
roots = ["deno.json", ".git"]
comment-token = "--"
grammar = "tablua"
language-servers = ["tablua"]
rainbow-brackets = true
indent = { tab-width = 2, unit = "  " }

[[grammar]]
name = "tablua"
source = { path = "/path/to/tablua/src/generated/tree-sitter" }
```

Then install the checked-in queries and verify the setup:

```sh
mkdir -p ~/.config/helix/runtime/queries/tlua
cp editors/helix/queries/tlua/*.scm ~/.config/helix/runtime/queries/tlua/
hx --grammar build
hx --health tlua
```

The grammar and highlight queries are generated from `grammar/tablua.baba` by
Baba's Tree-sitter target. A small external scanner handles line comments and
arbitrary-level Lua long strings and comments, which cannot be expressed by a
regular token. The tablua LSP layers type-aware semantic tokens, diagnostics,
and hover information over that syntax tree.

## Development

Regeneration requires Deno and exactly `tree-sitter 0.26.3`. Baba remains pinned
to 5.1.0. Regenerate the committed Wasm parser, Tree-sitter parser, editor
queries, and embedded assets after changing the grammar or its metadata:

```sh
deno task generate
deno task generate:check
deno task tree-sitter:check
```

Run the complete local verification suite with:

```sh
deno fmt --check
deno lint
deno task check
deno task test
deno task generate:check
deno task tree-sitter:check
```
