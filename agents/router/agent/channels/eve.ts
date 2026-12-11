import { eveChannel, type EveAuthFn } from "eve/channels/eve";
import { localDev, placeholderAuth, vercelOidc } from "eve/channels/auth";

// eve rejects eval tool stubs by default, even in development. This wraps
// localDev() so that only localhost callers (`eve dev`, `eve eval`) may create
// stubbed sessions. It is the local-development example from eve's docs
// (guides/auth-and-route-protection, "Tool replacement permission").
// The router's evals stub hand_off so that no peer agent has to be running.
const authenticateLocalDev = localDev();
const localDevWithToolStubs: EveAuthFn = async (request) => {
  const caller = await authenticateLocalDev(request);
  return caller ? { ...caller, allowToolStubs: true } : null;
};

export default eveChannel({
  auth: [
    // Lets the eve TUI and your Vercel deployments reach the deployed agent.
    vercelOidc(),
    // Open on localhost for `eve dev` and the REPL; ignored in production.
    localDevWithToolStubs,
    // This placeholder will not allow browser requests in production.
    // Replace it with your app's auth provider, like Auth.js or Clerk,
    // or use none() for a public demo.
    placeholderAuth(),
  ],
});
