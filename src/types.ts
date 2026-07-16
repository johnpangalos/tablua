export interface Position {
  readonly line: number;
  readonly column: number;
}

export interface SourceSpan {
  readonly start: number;
  readonly end: number;
  readonly startPosition: Position;
  readonly endPosition: Position;
}

export interface SourceFile {
  readonly path: string;
  readonly source: string;
}

export interface Diagnostic {
  readonly code: string;
  readonly path: string;
  readonly message: string;
  readonly span: SourceSpan;
}

export interface TypeCheckResult {
  readonly diagnostics: readonly Diagnostic[];
}

export type TranspileResult =
  | {
    readonly ok: true;
    readonly lua: string;
    readonly diagnostics: readonly [];
  }
  | { readonly ok: false; readonly diagnostics: readonly Diagnostic[] };

export interface TypeCheckOptions {
  readonly path?: string;
  readonly standardLibrary?: "lua54" | "none";
}

export interface TypeCheckFilesOptions {
  readonly standardLibrary?: "lua54" | "none";
}

export interface TranspileOptions {
  readonly path?: string;
}
