import type { Diagnostic, Position, SourceSpan } from "./types.ts";

export function positionAt(source: string, offset: number): Position {
  let line = 1;
  let column = 1;
  for (let index = 0; index < offset; index++) {
    const character = source.charCodeAt(index);
    if (character === 13) {
      line++;
      column = 1;
      if (source.charCodeAt(index + 1) === 10 && index + 1 < offset) index++;
    } else if (character === 10) {
      line++;
      column = 1;
    } else {
      column++;
    }
  }
  return { line, column };
}

export function sourceSpan(
  source: string,
  start: number,
  end: number,
): SourceSpan {
  return {
    start,
    end,
    startPosition: positionAt(source, start),
    endPosition: positionAt(source, end),
  };
}

export function diagnostic(
  source: string,
  path: string,
  code: string,
  message: string,
  start: number,
  end = start,
): Diagnostic {
  return { code, path, message, span: sourceSpan(source, start, end) };
}
