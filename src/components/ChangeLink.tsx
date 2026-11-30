import type { ReactNode } from "react";
import { useChangeBlocked } from "../lib/session";
import { whileViewing } from "./ui";

/**
 * A link that opens the editing screen (Edit, Continue editing). While an admin views the portal as
 * somebody else it is a control that is unavailable in the one way (`whileViewing`): focusable,
 * described by the viewing-as sentence, never a faded link that still acts.
 */
export function ChangeLink({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  const blocked = useChangeBlocked();
  if (blocked) return <button type="button" className={className} {...whileViewing(blocked).props}>{children}</button>;
  return <a className={className} href={href}>{children}</a>;
}
