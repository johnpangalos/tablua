function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function frame(message: unknown): Uint8Array {
  const body = JSON.stringify(message);
  return new TextEncoder().encode(
    `Content-Length: ${body.length}\r\n\r\n${body}`,
  );
}

function messagesFrom(bytes: Uint8Array): readonly Record<string, unknown>[] {
  const text = new TextDecoder().decode(bytes);
  const messages: Record<string, unknown>[] = [];
  let offset = 0;
  while (offset < text.length) {
    const headerEnd = text.indexOf("\r\n\r\n", offset);
    if (headerEnd < 0) break;
    const header = text.slice(offset, headerEnd);
    const match = header.match(/Content-Length:\s*(\d+)/iu);
    if (match === null) throw new Error("response has no Content-Length");
    const bodyStart = headerEnd + 4;
    const bodyEnd = bodyStart + Number(match[1]);
    messages.push(JSON.parse(text.slice(bodyStart, bodyEnd)));
    offset = bodyEnd;
  }
  return messages;
}

Deno.test("LSP serves documented hover markdown", async () => {
  const source = `--- The answer.\nlocal answer: number = 42\nprint(answer)\n`;
  const requests = [
    { jsonrpc: "2.0", id: 1, method: "initialize", params: {} },
    {
      jsonrpc: "2.0",
      method: "textDocument/didOpen",
      params: {
        textDocument: {
          uri: "file:///example.tlua",
          languageId: "tlua",
          version: 1,
          text: source,
        },
      },
    },
    {
      jsonrpc: "2.0",
      id: 2,
      method: "textDocument/hover",
      params: {
        textDocument: { uri: "file:///example.tlua" },
        position: { line: 2, character: 7 },
      },
    },
    {
      jsonrpc: "2.0",
      id: 4,
      method: "textDocument/semanticTokens/full",
      params: { textDocument: { uri: "file:///example.tlua" } },
    },
    { jsonrpc: "2.0", id: 3, method: "shutdown", params: null },
    { jsonrpc: "2.0", method: "exit", params: null },
  ];
  const command = new Deno.Command(Deno.execPath(), {
    args: ["run", "src/lsp.ts"],
    stdin: "piped",
    stdout: "piped",
    stderr: "piped",
  }).spawn();
  const writer = command.stdin.getWriter();
  for (const request of requests) await writer.write(frame(request));
  await writer.close();
  const output = await command.output();
  assert(output.success, new TextDecoder().decode(output.stderr));
  const messages = messagesFrom(output.stdout);
  const initializeResponse = messages.find((message) => message.id === 1);
  assert(
    JSON.stringify(initializeResponse?.result).includes("tablua-lsp"),
    "language server name is missing",
  );
  const hoverResponse = messages.find((message) => message.id === 2);
  assert(hoverResponse !== undefined, "hover response is missing");
  const markdown = JSON.stringify(hoverResponse.result);
  assert(
    markdown.includes("local answer: number = 42"),
    "whole expression is missing",
  );
  assert(markdown.includes("```tlua\\nnumber"), "type block is missing");
  assert(markdown.includes("The answer."), "documentation is missing");
  const semanticResponse = messages.find((message) => message.id === 4);
  const semanticResult = semanticResponse?.result as
    | { data?: unknown }
    | undefined;
  assert(
    Array.isArray(semanticResult?.data),
    "semantic-token response is missing",
  );
  assert(semanticResult.data.length > 0, "semantic-token response is empty");
});
