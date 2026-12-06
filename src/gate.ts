/**
 * The invite gate in front of parents.suited.ae (family onboarding, 6 Dec 2026). The public must see no change:
 * today the domain sends everyone to www.suited.ae. With VITE_INVITE_ONLY=on the app does that itself, for everyone
 * without an invite, so the domain redirect can be lifted for testers only:
 *
 *   /join?invite=<code>   keeps the invite on this device (checked by the Money service), then the new family setup
 *   anything else          the parent app as before, still only for a device holding an invite
 *   no invite              straight to www.suited.ae (exactly today's behaviour)
 *
 * The invite only opens the door: who may use the new flow is decided by the Money service (familyOnboarding, the
 * tester ring), never here.
 */
export const INVITE_KEY = "suited.invite";
export const PUBLIC_HOME = "https://www.suited.ae";

export type Decision = { kind: "redirect"; to: string } | { kind: "join"; invite: string } | { kind: "app" };

export function decide(loc: { pathname: string; search: string; hostname: string }, inviteOnly: boolean, stored: string | null): Decision {
  const fromUrl = new URLSearchParams(loc.search).get("invite")?.trim() ?? "";
  const invite = fromUrl || stored || "";
  const local = loc.hostname === "localhost" || loc.hostname === "127.0.0.1" || /^192\.168\./.test(loc.hostname);
  if (inviteOnly && !invite && !local) return { kind: "redirect", to: PUBLIC_HOME };
  if (loc.pathname === "/join" || loc.pathname.startsWith("/join/")) return { kind: "join", invite };
  return { kind: "app" };
}
