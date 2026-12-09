import Anthropic from "@anthropic-ai/sdk";
import { getVercelOidcToken } from "@vercel/oidc";

/**
 * Claude for the intranet's server features (playbook import, FAQ translation).
 *
 * Calls Claude through Vercel AI Gateway (billed to the Vercel team; on Vercel it signs in with the
 * deployment's OIDC token, so no key is needed; locally set AI_GATEWAY_API_KEY or run `vercel env pull`).
 * If ANTHROPIC_API_KEY is set, it calls the Claude API directly instead.
 */

const direct = () => Boolean(process.env.ANTHROPIC_API_KEY);
export const claudeConfigured = () => direct() || Boolean(process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN || process.env.VERCEL);

/** `direct` is true when calling the Claude API itself (then API-only features such as server-side fallbacks are available). */
export async function claude(): Promise<{ client: Anthropic; model: string; direct: boolean }> {
  if (direct()) return { client: new Anthropic(), model: "claude-opus-5-5", direct: true };
  const apiKey = process.env.AI_GATEWAY_API_KEY || (await getVercelOidcToken());
  return { client: new Anthropic({ apiKey, baseURL: "https://ai-gateway.vercel.sh" }), model: "anthropic/claude-opus-5.5", direct: false };
}
