#!/usr/bin/env node
// Minimal stdio MCP server used by tests: tools "echo" and "fail", one prompt.
import { createInterface } from 'node:readline';

const rl = createInterface({ input: process.stdin });
const send = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);
process.stdout.write('this log line is not JSON and must be ignored\n');

rl.on('line', (line) => {
  const message = JSON.parse(line);
  if (message.id === undefined) return;
  switch (message.method) {
    case 'initialize':
      send({
        jsonrpc: '2.0',
        id: message.id,
        result: {
          protocolVersion: message.params.protocolVersion,
          capabilities: { tools: {}, prompts: {} },
          serverInfo: { name: 'echo', version: '1.0.0' },
          instructions: 'Use echo to repeat text.',
        },
      });
      break;
    case 'tools/list':
      if (!message.params?.cursor) {
        send({
          jsonrpc: '2.0',
          id: message.id,
          result: {
            tools: [{ name: 'echo', description: 'Echo text back', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false } }],
            nextCursor: 'page2',
          },
        });
      } else {
        send({ jsonrpc: '2.0', id: message.id, result: { tools: [{ name: 'fail', description: 'Always fails', inputSchema: { type: 'object' } }] } });
      }
      break;
    case 'prompts/list':
      send({ jsonrpc: '2.0', id: message.id, result: { prompts: [{ name: 'greet' }] } });
      break;
    case 'tools/call':
      if (message.params.name === 'echo') {
        send({ jsonrpc: '2.0', id: message.id, result: { content: [{ type: 'text', text: `echo: ${message.params.arguments.text}` }] } });
      } else {
        send({ jsonrpc: '2.0', id: message.id, result: { isError: true, content: [{ type: 'text', text: 'it failed' }] } });
      }
      break;
    default:
      send({ jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'not found' } });
  }
});
