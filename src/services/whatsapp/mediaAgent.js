/**
 * Which agent outbound requests to WhatsApp leave through.
 *
 * One decision, held in one place, because getting it wrong is invisible: the
 * media loads, from the wrong IP — the single thing the proxy exists to
 * prevent. `createConnection` already refuses to connect on an unusable proxy
 * for the same reason.
 *
 * It lives in its own module so that code which only *uses* the agent —
 * newsletter uploads, avatar downloads, the thumbnail probe — does not have to
 * import the 1,900-line connection service to get at it, and cannot reach any
 * of the rest of its state by accident.
 */

/** The agent the live socket was built with, or null for a direct connection. */
let activeAgent = null;
/** Whether a proxy is configured at all, which decides what "null" means. */
let proxyRequired = false;

/**
 * Called by the connection whenever a socket is built or torn down.
 *
 * @param {import("node:http").Agent|null} agent
 * @param {boolean} required whether a proxy is configured for this connection
 */
export function setMediaAgent(agent, required = false) {
  activeAgent = agent ?? null;
  proxyRequired = Boolean(required);
}

/**
 * The agent every outbound request to WhatsApp must use.
 *
 * Throws rather than returning null when a proxy is configured but no agent
 * exists. Falling back to a direct connection is the failure this whole
 * arrangement exists to prevent.
 *
 * @returns {import("node:http").Agent|null} null means "no proxy configured"
 */
export function waMediaAgent() {
  if (proxyRequired && !activeAgent) {
    throw new Error(
      "A WhatsApp proxy is configured but no agent is available — refusing to request media directly",
    );
  }
  return activeAgent;
}

export default { setMediaAgent, waMediaAgent };
