# tlua

`tlua` is a synchronous gradually typed Lua 5.4 checker and type-erasing
transpiler for Deno.

```ts
import { transpile, typeCheck } from "@mewhhaha/tlua";

typeCheck("local answer: number = 42");
transpile("local answer: number = 42");
```

The transpiler replaces type syntax with whitespace. Output has the same UTF-16
length and line endings as its input, and runtime characters retain their source
offsets.

```sh
deno run --allow-read src/cli.ts check program.tlua
deno run --allow-read src/cli.ts transpile program.tlua
deno run --allow-read --allow-write src/cli.ts transpile src --out-dir build
```
