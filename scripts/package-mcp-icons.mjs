// Keep MCP branding identical to the existing website logos. Data URIs avoid
// cross-origin image requests from clients connected to the managed endpoint.
import { readFile, writeFile } from "node:fs/promises";

for (const [source, destination] of [
  ["../public/assets/app-icon.png", "../supabase/functions/mcp/branding.mjs"],
  ["../mcp/assets/sharepenny-icon.png", "../supabase/functions/sharepenny-mcp/branding.mjs"],
]) {
  const bytes = await readFile(new URL(source, import.meta.url));
  if (bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" || bytes.length > 65536)
    throw new Error(`Use a compact PNG logo: ${source}`);
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
  const icon = { src: `data:image/png;base64,${bytes.toString("base64")}`, mimeType: "image/png", sizes: [`${width}x${height}`] };
  await writeFile(new URL(destination, import.meta.url),
    `// Generated from ${source}; regenerate with node scripts/package-mcp-icons.mjs.\nexport const connectorIcon = ${JSON.stringify(icon)};\n`);
}
console.log("Packaged Elsewhere and Sharepenny logos for MCP.");
