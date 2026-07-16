#!/usr/bin/env -S deno run

import { hoverAt, hoverMarkdown } from "./hover.ts";
import { typeCheck } from "./mod.ts";
import type { Diagnostic } from "./types.ts";
import { semanticTokens, semanticTokenTypes } from "./semantic_tokens.ts";

interface DocumentState {
  readonly uri: string;
  readonly source: string;
}

interface JsonRpcRequest {
  readonly jsonrpc: "2.0";
  readonly id?: number | string;
  readonly method: string;
  readonly params?: unknown;
}

const documents = new Map<string, DocumentState>();
const decoder = new TextDecoder();
const encoder = new TextEncoder();
let input = new Uint8Array();
let shuttingDown = false;

function sourceOffset(source: string, line: number, character: number): number {
  let offset = 0;
  for (
    let currentLine = 0;
    currentLine < line && offset < source.length;
    currentLine++
  ) {
    const newline = source.indexOf("\n", offset);
    offset = newline < 0 ? source.length : newline + 1;
  }
  return Math.min(offset + character, source.length);
}

function pathFromUri(uri: string): string {
  try {
    return decodeURIComponent(new URL(uri).pathname);
  } catch {
    return uri;
  }
}

function lspDiagnostic(diagnostic: Diagnostic) {
  return {
    range: {
      start: {
        line: diagnostic.span.startPosition.line - 1,
        character: diagnostic.span.startPosition.column - 1,
      },
      end: {
        line: diagnostic.span.endPosition.line - 1,
        character: diagnostic.span.endPosition.column - 1,
      },
    },
    severity: 1,
    code: diagnostic.code,
    source: "tablua",
    message: diagnostic.message,
  };
}

async function send(message: unknown): Promise<void> {
  const body = encoder.encode(JSON.stringify(message));
  const header = encoder.encode(`Content-Length: ${body.length}\r\n\r\n`);
  await Deno.stdout.write(header);
  await Deno.stdout.write(body);
}

async function publishDiagnostics(document: DocumentState): Promise<void> {
  const result = typeCheck(document.source, {
    path: pathFromUri(document.uri),
  });
  await send({
    jsonrpc: "2.0",
    method: "textDocument/publishDiagnostics",
    params: {
      uri: document.uri,
      diagnostics: result.diagnostics.map(lspDiagnostic),
    },
  });
}

function object(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null
    ? value as Record<string, unknown>
    : {};
}

async function respond(
  request: JsonRpcRequest,
  result: unknown,
): Promise<void> {
  if (request.id === undefined) return;
  await send({ jsonrpc: "2.0", id: request.id, result });
}

async function handle(request: JsonRpcRequest): Promise<void> {
  const params = object(request.params);
  if (request.method === "initialize") {
    await respond(request, {
      capabilities: {
        hoverProvider: true,
        semanticTokensProvider: {
          legend: { tokenTypes: semanticTokenTypes, tokenModifiers: [] },
          full: true,
        },
        textDocumentSync: { openClose: true, change: 1 },
      },
      serverInfo: { name: "tablua-lsp", version: "0.1.0" },
    });
    return;
  }
  if (request.method === "shutdown") {
    shuttingDown = true;
    await respond(request, null);
    return;
  }
  if (request.method === "exit") Deno.exit(shuttingDown ? 0 : 1);

  const textDocument = object(params.textDocument);
  const uri = typeof textDocument.uri === "string"
    ? textDocument.uri
    : undefined;
  if (request.method === "textDocument/didOpen" && uri !== undefined) {
    const source = typeof textDocument.text === "string"
      ? textDocument.text
      : "";
    const document = { uri, source };
    documents.set(uri, document);
    await publishDiagnostics(document);
    return;
  }
  if (request.method === "textDocument/didChange" && uri !== undefined) {
    const changes = Array.isArray(params.contentChanges)
      ? params.contentChanges
      : [];
    const latest = object(changes.at(-1));
    const source = typeof latest.text === "string"
      ? latest.text
      : documents.get(uri)?.source ?? "";
    const document = { uri, source };
    documents.set(uri, document);
    await publishDiagnostics(document);
    return;
  }
  if (request.method === "textDocument/didClose" && uri !== undefined) {
    documents.delete(uri);
    await send({
      jsonrpc: "2.0",
      method: "textDocument/publishDiagnostics",
      params: { uri, diagnostics: [] },
    });
    return;
  }
  if (request.method === "textDocument/hover" && uri !== undefined) {
    const document = documents.get(uri);
    const position = object(params.position);
    if (document === undefined) return await respond(request, null);
    const line = typeof position.line === "number" ? position.line : 0;
    const character = typeof position.character === "number"
      ? position.character
      : 0;
    const hover = hoverAt(
      document.source,
      sourceOffset(document.source, line, character),
    );
    await respond(
      request,
      hover === undefined ? null : {
        contents: { kind: "markdown", value: hoverMarkdown(hover) },
      },
    );
    return;
  }
  if (
    request.method === "textDocument/semanticTokens/full" && uri !== undefined
  ) {
    const document = documents.get(uri);
    await respond(
      request,
      document === undefined ? null : { data: semanticTokens(document.source) },
    );
  }
}

async function readMessage(): Promise<JsonRpcRequest | undefined> {
  while (true) {
    const text = decoder.decode(input);
    const headerEnd = text.indexOf("\r\n\r\n");
    if (headerEnd >= 0) {
      const match = text.slice(0, headerEnd).match(
        /(?:^|\r\n)Content-Length:\s*(\d+)/iu,
      );
      if (match === null) {
        throw new Error("LSP message is missing Content-Length");
      }
      const bodyStart = headerEnd + 4;
      const bodyLength = Number(match[1]);
      if (input.length >= bodyStart + bodyLength) {
        const body = decoder.decode(
          input.slice(bodyStart, bodyStart + bodyLength),
        );
        input = input.slice(bodyStart + bodyLength);
        return JSON.parse(body) as JsonRpcRequest;
      }
    }
    const chunk = new Uint8Array(8192);
    const length = await Deno.stdin.read(chunk);
    if (length === null) return undefined;
    const combined = new Uint8Array(input.length + length);
    combined.set(input);
    combined.set(chunk.subarray(0, length), input.length);
    input = combined;
  }
}

if (import.meta.main) {
  while (true) {
    const request = await readMessage();
    if (request === undefined) break;
    await handle(request);
  }
}
