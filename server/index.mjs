#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { SpicetifyBridge } from './bridge.mjs';
import { loadOrCreateConfig } from './config.mjs';
import { createSpicetifyMcpServer } from './mcp-server.mjs';

async function main() {
  const config = loadOrCreateConfig();
  const bridge = new SpicetifyBridge({
    host: config.host,
    port: config.port,
    token: config.token,
  });

  const status = await bridge.start();
  process.stderr.write(
    `[spicetify-mcp] Bridge ready (${status.mode}) on ws://${status.host}:${status.port} ` +
      `(hashes: ${status.graphqlHashesLoaded.length})\n`
  );

  const mcpServer = createSpicetifyMcpServer(bridge);
  const transport = new StdioServerTransport();
  await mcpServer.connect(transport);

  const shutdown = async () => {
    try {
      await bridge.stop();
    } catch {
      // ignore shutdown error
    }
    process.exit(0);
  };

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

main().catch((err) => {
  process.stderr.write(`[spicetify-mcp] Fatal startup error: ${err instanceof Error ? err.stack : String(err)}\n`);
  process.exit(1);
});
