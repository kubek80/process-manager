import { ConciergeBell, ExternalLink } from "lucide-react";
import "../services.css";
import { useCatalog } from "../lib/catalog";
import { askWho, formName, formWords, serviceOf } from "../lib/services";
import type { Service } from "../types";
import { href } from "../lib/store";

/**
 * The service a step requests, as a box in the step (the step's panel, the checklist, print), built
 * as the sub-pattern box is, in the service's own tint: a small "Service request" label, the
 * service's name (the one link to its page, where what to prepare is said), whom to ask, and the
 * button that opens its request form. One no longer in the lists says so.
 */
export function ServiceBox({ id }: { id: string }) {
  const { catalog } = useCatalog();
  const s = serviceOf(catalog, id);
  if (!s) return <div className="svc-box missing"><ConciergeBell size={16} aria-hidden="true" /><p className="muted small">This step requests a service that is not listed any more (“{id}”).</p></div>;
  const team = catalog.teams.find((t) => t.id === s.team)?.name ?? s.team;
  return (
    <div className="svc-box" role="group" aria-label={`Service request: ${s.name}`}>
      <div className="svc-box-head">
        <ConciergeBell size={16} aria-hidden="true" />
        <div>
          <span className="muted small">Service request</span>
          <a className="svc-box-name" href={href({ page: "service", id: s.id })}><strong>{s.name}</strong></a>
          <span className="svc-box-ask small">Ask {askWho(team)}</span>
        </div>
        <span className="svc-ask-at"><RequestButton service={s} size="small" host /></span>
      </div>
    </div>
  );
}

/**
 * A service as a card, the one card wherever services are listed (#/services, a team's page): who
 * performs it (left out on that team's own page: pass no `team`), its name as the card's link, its
 * summary and its request button.
 */
export function ServiceCard({ service, team, heading = "h2" }: { service: Service; team?: string; heading?: "h2" | "h3" }) {
  const H = heading;
  return (
    <li className="card svc-card" data-id={service.id}>
      {/* the service's mark, as a pattern's or a standard's card carries its kind; who performs it beside it. On
          Services (where everything is a service: `team` given) the tag is for the eye only; on a team's page it is said */}
      <div className="card-top"><span className="card-eyebrow"><span className="kind-tag service" aria-hidden={team !== undefined || undefined}><ConciergeBell size={13} aria-hidden="true" />Service</span>{team !== undefined && <span className="card-cat">Performed by {team}</span>}</span></div>
      <H className="card-title"><a className="card-link" href={href({ page: "service", id: service.id })}>{service.name}</a></H>
      {service.summary && <p className="card-summary">{service.summary}</p>}
      <div className="svc-card-foot"><RequestButton service={service} size="small" /></div>
    </li>
  );
}

/**
 * The one button that opens a service's request form, in a new tab, its icon after its words
 * everywhere; its size by its place: `primary` on the service's page (the view's one main button),
 * `small` where the app uses small buttons (cards, boxes, lists), else an ordinary other button.
 */
export function RequestButton({ service, size, host }: { service: Service; size?: "small" | "primary";
  /** Says where it leads beside it ("Opens forms.example.com"): on the service's page and in a step's box. */
  host?: boolean }) {
  const where = formHost(service.form);
  return (
    <>
      <a className={`btn ${size ?? ""} svc-request typed-words`.replace(/\s+/g, " ").trim()} href={service.form} target="_blank" rel="noopener noreferrer" aria-label={formName(service)}>
        {formWords(service)}<ExternalLink size={size === "small" ? 13 : 15} aria-hidden="true" />
      </a>
      {host && where && <span className="svc-host muted small">Opens {where}</span>}
      {/* on paper the button is gone: its words and the form's address, spelled out */}
      <span className="print-only svc-print-form">{formWords(service)}: {service.form}</span>
    </>
  );
}

/** The host a request form opens ("forms.example.com"), for the line beside the button; "" when it is no web address. */
export function formHost(form: string | undefined): string {
  try { const u = new URL(form ?? ""); return /^https?:$/.test(u.protocol) ? u.host : ""; } catch { return ""; }
}
