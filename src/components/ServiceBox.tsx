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
    <div className="svc-box">
      <div className="svc-box-head">
        <ConciergeBell size={16} aria-hidden="true" />
        <div>
          <span className="muted small">Service request</span>
          <a className="svc-box-name" href={href({ page: "service", id: s.id })}><strong>{s.name}</strong></a>
          <span className="svc-box-ask small">Ask {askWho(team)}</span>
        </div>
        <RequestButton service={s} size="small" />
      </div>
    </div>
  );
}

/**
 * The one button that opens a service's request form, in a new tab, its icon after its words
 * everywhere; its size by its place: `primary` on the service's page (the view's one main button),
 * `small` where the app uses small buttons (cards, boxes, lists), else an ordinary other button.
 */
export function RequestButton({ service, size }: { service: Service; size?: "small" | "primary" }) {
  return (
    <a className={`btn ${size ?? ""} svc-request`.replace(/\s+/g, " ").trim()} href={service.form} target="_blank" rel="noopener noreferrer" aria-label={formName(service)}>
      {formWords(service)}<ExternalLink size={size === "small" ? 13 : 15} aria-hidden="true" />
    </a>
  );
}
