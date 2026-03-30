import { commands } from "./commands";

/**
 * Replace cid: image references in HTML with base64 data URIs.
 */
export async function resolveCidImages(
  html: string,
  envelopeId: number
): Promise<string> {
  // Find all cid: references
  const cidRegex = /src=["']cid:([^"']+)["']/gi;
  const matches: { full: string; cid: string }[] = [];
  let match;
  while ((match = cidRegex.exec(html)) !== null) {
    matches.push({ full: match[0], cid: match[1] });
  }

  if (matches.length === 0) return html;

  // Resolve all CIDs in parallel
  const resolved = await Promise.all(
    matches.map(async ({ cid }) => {
      const dataUri = await commands.getAttachmentData(envelopeId, cid);
      return { cid, dataUri };
    })
  );

  let result = html;
  for (const { cid, dataUri } of resolved) {
    if (dataUri) {
      // Replace all occurrences of this CID
      const cidPattern = new RegExp(
        `src=["']cid:${cid.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']`,
        "gi"
      );
      result = result.replace(cidPattern, `src="${dataUri}"`);
    }
  }

  return result;
}
