import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { createGroceryMCPServer } from "./GroceryMCPServer";

async function main() {
  const transport = new StdioServerTransport();

  await createGroceryMCPServer().connect(transport);
}

main().catch((error) => {
  console.error("Grocery MCP server failed:", error);
  process.exit(1);
});
