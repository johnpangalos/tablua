import { diagnostic } from "./source.ts";
import type { SyntaxCursor } from "./generated/wasm/mod.ts";
import type { Diagnostic } from "./types.ts";

/**
 * Structural member resolution over the parse tree.
 *
 * The token-based checks in checker.ts cannot see `a.b.c`, because a flat token
 * list has no notion of what `a` is. This walks the cursor that the parser
 * already produces and resolves member chains against `declare const` types and
 * `type` aliases.
 *
 * Deliberately conservative: a chain is only reported when every segment before
 * it resolved to a closed object type. Anything this pass cannot model yet
 * (unions, function types, arrays, generics, index signatures) resolves to
 * `undefined` and silently stops the walk, so an unsupported type never
 * produces a false positive.
 */

interface ObjectShape {
  readonly members: ReadonlyMap<string, SyntaxCursor>;
  /** `{ [key: string]: T }` admits any name, so a miss proves nothing. */
  readonly open: boolean;
}

/**
 * Type aliases and `declare const` bindings in scope.
 *
 * Cursors here may come from other files. That is safe because resolution only
 * reads their structure; the only spans reported are taken from the file being
 * checked.
 */
export interface DeclarationEnv {
  readonly aliases: ReadonlyMap<string, SyntaxCursor>;
  readonly globals: ReadonlyMap<string, SyntaxCursor>;
}

/** Whitespace is a skip rule and comments are blanked, so no trivia to filter. */
function ruleChildren(cursor: SyntaxCursor): readonly SyntaxCursor[] {
  return cursor.type === "rule" ? cursor.children() : [];
}

function isRule(cursor: SyntaxCursor, name: string): boolean {
  return cursor.type === "rule" && cursor.name === name;
}

/**
 * The grammar routes every type through a chain of single-child pass-through
 * rules (type_expression -> union_type -> ... -> primary_type). Descend to the
 * first node that actually carries shape. A node with more than one meaningful
 * child is a real construct (a union, an optional, an array) and stops descent.
 */
function unwrapType(cursor: SyntaxCursor): SyntaxCursor {
  let current = cursor;
  for (;;) {
    const children = ruleChildren(current);
    if (children.length !== 1 || children[0].type !== "rule") return current;
    current = children[0];
  }
}

function readObjectMember(
  member: SyntaxCursor,
): {
  readonly name?: string;
  readonly type?: SyntaxCursor;
  readonly index: boolean;
} {
  const children = ruleChildren(member);
  const first = children[0];
  if (first?.type === "token" && first.text === "[") return { index: true };
  if (first?.type !== "token") return { index: false };
  const type = children.find((child) => child.type === "rule");
  return { name: first.text, type, index: false };
}

function objectShape(objectType: SyntaxCursor): ObjectShape {
  const members = new Map<string, SyntaxCursor>();
  let open = false;
  for (const child of ruleChildren(objectType)) {
    if (!isRule(child, "object_member")) continue;
    const member = readObjectMember(child);
    if (member.index) {
      open = true;
      continue;
    }
    if (member.name === undefined || member.type === undefined) continue;
    members.set(member.name, member.type);
  }
  return { members, open };
}

/** Resolve a type node to an object shape, following named aliases. */
function resolveShape(
  type: SyntaxCursor,
  aliases: ReadonlyMap<string, SyntaxCursor>,
  seen: ReadonlySet<string>,
): ObjectShape | undefined {
  const node = unwrapType(type);
  if (isRule(node, "object_type")) return objectShape(node);
  if (!isRule(node, "primary_type")) return undefined;
  const children = ruleChildren(node);
  if (children.length !== 1 || children[0].type !== "token") return undefined;
  const name = children[0].text;
  const target = aliases.get(name);
  if (target === undefined || seen.has(name)) return undefined;
  return resolveShape(target, aliases, new Set([...seen, name]));
}

/** Collect the type aliases and `declare const` bindings a file contributes. */
export function collectDeclarations(root: SyntaxCursor): DeclarationEnv {
  const aliases = new Map<string, SyntaxCursor>();
  const globals = new Map<string, SyntaxCursor>();
  const visit = (cursor: SyntaxCursor): void => {
    if (cursor.type !== "rule") return;
    if (isRule(cursor, "type_declaration")) {
      const children = ruleChildren(cursor);
      const name = children.find((child) =>
        child.type === "token" && child.text !== "type" &&
        child.text !== "export" && child.text !== "="
      );
      const type = children.find((child) => child.type === "rule");
      if (name?.type === "token" && type !== undefined) {
        aliases.set(name.text, type);
      }
    }
    if (isRule(cursor, "ambient_declaration")) {
      const children = ruleChildren(cursor);
      const isConst = children.some((child) =>
        child.type === "token" && child.text === "const"
      );
      const name = children.find((child) =>
        child.type === "token" && child.text !== "declare" &&
        child.text !== "const"
      );
      const annotation = children.find((child) =>
        isRule(child, "type_annotation")
      );
      if (isConst && name?.type === "token" && annotation !== undefined) {
        const type = ruleChildren(annotation).find((child) =>
          child.type === "rule"
        );
        if (type !== undefined) globals.set(name.text, type);
      }
    }
    for (const child of cursor.children()) visit(child);
  };
  visit(root);
  return { aliases, globals };
}

/** Spans of suffixed_expressions that are assignment targets. */
function collectAssignmentTargets(root: SyntaxCursor): ReadonlySet<string> {
  const targets = new Set<string>();
  const visit = (cursor: SyntaxCursor): void => {
    if (cursor.type !== "rule") return;
    if (isRule(cursor, "assignment_or_call")) {
      const children = ruleChildren(cursor);
      const equals = children.findIndex((child) =>
        child.type === "token" && child.text === "="
      );
      if (equals >= 0) {
        for (const child of children.slice(0, equals)) {
          if (isRule(child, "suffixed_expression")) {
            targets.add(`${child.span.start}:${child.span.end}`);
          }
        }
      }
    }
    for (const child of cursor.children()) visit(child);
  };
  visit(root);
  return targets;
}

/**
 * Walk a suffixed_expression's `.name` suffixes against a declared base type,
 * reporting the first name that its object type does not carry.
 */
function checkChain(
  cursor: SyntaxCursor,
  source: string,
  path: string,
  aliases: ReadonlyMap<string, SyntaxCursor>,
  globals: ReadonlyMap<string, SyntaxCursor>,
): Diagnostic | undefined {
  const children = ruleChildren(cursor);
  const base = children[0];
  if (base?.type !== "token") return undefined;
  const declared = globals.get(base.text);
  if (declared === undefined) return undefined;

  let shape = resolveShape(declared, aliases, new Set());
  let resolvedPath = base.text;
  for (const suffix of children.slice(1)) {
    if (!isRule(suffix, "suffix")) continue;
    const parts = ruleChildren(suffix);
    // Only plain `.name` access; calls, `[k]`, and `:method()` need call and
    // self modelling that this pass does not do yet.
    if (parts.length !== 2) return undefined;
    if (parts[0].type !== "token" || parts[0].text !== ".") return undefined;
    if (parts[1].type !== "token") return undefined;
    if (shape === undefined || shape.open) return undefined;
    const name = parts[1];
    const member = shape.members.get(name.text);
    if (member === undefined) {
      return diagnostic(
        source,
        path,
        "TLUA2003",
        `${JSON.stringify(resolvedPath)} has no member ${
          JSON.stringify(name.text)
        }`,
        name.span.start,
        name.span.end,
      );
    }
    shape = resolveShape(member, aliases, new Set());
    resolvedPath = `${resolvedPath}.${name.text}`;
  }
  return undefined;
}

/** Merge declaration environments; later entries win on a name collision. */
export function mergeDeclarations(
  envs: readonly DeclarationEnv[],
): DeclarationEnv {
  const aliases = new Map<string, SyntaxCursor>();
  const globals = new Map<string, SyntaxCursor>();
  for (const env of envs) {
    for (const [name, type] of env.aliases) aliases.set(name, type);
    for (const [name, type] of env.globals) globals.set(name, type);
  }
  return { aliases, globals };
}

/**
 * Report member accesses that a declared type does not carry.
 *
 * `ambient` holds declarations from the rest of the project, which is how a
 * `.d.tlua` stub reaches the code that uses it. The file's own declarations
 * take precedence.
 */
export function checkMembers(
  source: string,
  path: string,
  root: SyntaxCursor,
  ambient?: DeclarationEnv,
): readonly Diagnostic[] {
  const { aliases, globals } = mergeDeclarations(
    [
      ambient ?? { aliases: new Map(), globals: new Map() },
      collectDeclarations(root),
    ],
  );
  if (globals.size === 0) return [];
  const targets = collectAssignmentTargets(root);
  const diagnostics: Diagnostic[] = [];
  const visit = (cursor: SyntaxCursor): void => {
    if (cursor.type !== "rule") return;
    if (
      isRule(cursor, "suffixed_expression") &&
      !targets.has(`${cursor.span.start}:${cursor.span.end}`)
    ) {
      const found = checkChain(cursor, source, path, aliases, globals);
      if (found !== undefined) diagnostics.push(found);
    }
    for (const child of cursor.children()) visit(child);
  };
  visit(root);
  return diagnostics;
}
