import { ArrowUpRight, ConciergeBell, ExternalLink } from "lucide-react";
import "../services.css";
import { useCatalog } from "../lib/catalog";
import { askWho, formName, formWords, serviceOf } from "../lib/services";
import { href } from "../lib/store";
import { GroupLink } from "./GroupParts";

/**
 * The service a step requests, as a box in the step (the step's panel, the checklist, print), worded
 * as what to do: "Ask the DNS team: DNS record change" (the name leads to its page), its summary,
 * a link to read what to prepare, and the button that opens its request form. One no longer in
 * the lists says so.
 */
export function ServiceBox({ id }: { id: string }) {
  const { catalog } = useCatalog();
  const s = serviceOf(catalog, id);
  if (!s) return <div className="svc-box missing"><ConciergeBell size={16} aria-hidden="true" /><p className="muted small">This step requests a service that is not listed any more (“{id}”).</p></div>;
  const team = catalog.teams.find((t) => t.id === s.team);
  return (
    <div className="svc-box">
      <div className="svc-box-head">
        <ConciergeBell size={16} aria-hidden="true" />
        <p className="svc-box-ask">
          {team ? <>Ask <GroupLink kind="team" id={team.id}>{askWho(team.name)}</GroupLink></> : <>Ask {askWho(s.team)}</>}:{" "}
          <a className="svc-box-name" href={href({ page: "service", id: s.id })}><strong>{s.name}</strong><ArrowUpRight size={13} aria-hidden="true" /></a>
        </p>
      </div>
      {s.summary && <p className="svc-box-summary small">{s.summary}</p>}
      <a className="svc-box-prepare small" href={href({ page: "service", id: s.id })}>Read what to prepare before you ask</a>
      <a className="btn link-btn svc-request" href={s.form} target="_blank" rel="noopener noreferrer" aria-label={formName(s)}><ExternalLink size={15} aria-hidden="true" />{formWords(s)}</a>
    </div>
  );
}
