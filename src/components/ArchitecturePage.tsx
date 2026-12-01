import { ArrowLeft, PencilLine, Shapes } from "lucide-react";
import type { FeedbackByTarget, Process, Standard } from "../types";
import { useCatalog } from "../lib/catalog";
import { canCreate, canManageLists } from "../lib/rights";
import { usePerms } from "../lib/session";
import type { MetaByKind } from "../lib/sorting";
import { href } from "../lib/store";
import { GroupDocs } from "./GroupPage";
import "../group.css";

/**
 * The page of one architecture (a way systems are built, such as event-driven): a sibling of the
 * page of a pillar. Its name, other names and description, and the patterns and standards tagged
 * with it through `GroupDocs` (the same search, cards and draft rule as every list, and its one
 * button to the search). It is a tag, and the page says so: what is about systems built that way,
 * never what is meant only for them.
 */
export function ArchitecturePage({ id, processes, standards, feedback, meta }: {
  id: string; processes: Process[]; standards: Standard[]; feedback?: FeedbackByTarget; meta?: MetaByKind;
}) {
  const { catalog } = useCatalog();
  const perms = usePerms();
  const entry = (catalog.patterns ?? []).find((p) => p.id === id)!;
  const also = (entry.alsoCalled ?? []).filter((a) => a.trim());
  // how a document is tagged is said only to whoever can write one
  const writes = canCreate(perms, "process") || canCreate(perms, "standard");
  return (
    <div className="page group-page cluster-page architecture-page" data-group="architecture">
      {/* to the readers' list of architectures for everyone (lists managers have "Edit in Admin › Tools" for the other) */}
      <a className="back" href={href({ page: "catalog", list: "patterns", id })}><ArrowLeft size={16} aria-hidden="true" />All architectures</a>
      <header className="group-head">
        <div className="group-kicker">
          <span className="group-kind"><Shapes size={14} aria-hidden="true" />Architecture</span>
        </div>
        {/* its other names stay with its name; on a phone the edit button comes after its meaning */}
        <div className="group-title-row">
          <div className="architecture-name">
            <h1>{entry.name}</h1>
            {also.length > 0 && <p className="group-part">Also called {also.join(", ")}</p>}
          </div>
          {canManageLists(perms) && <a className="btn architecture-edit" href={href({ page: "admin", section: "lists", list: "patterns", id })}><PencilLine size={15} aria-hidden="true" />Edit in Admin › Tools</a>}
        </div>
        {/* its own meaning first; what an architecture is, in general, after it as a quiet aside at the same width */}
        {entry.description?.trim()
          ? <p className="lead group-lead">{entry.description}</p>
          : <p className="muted group-lead">No description yet.</p>}
        <p className="architecture-what">An architecture is a way systems are built. Patterns and standards are tagged with the architectures they are about; a tag never limits where they apply.</p>
      </header>
      <div className="group-body architecture-body">
        <GroupDocs filters={{ pattern: [id] }} heading="Standards and patterns about systems built this way"
          empty={writes ? "Nothing is tagged with this architecture yet. A pattern or standard is tagged on its editing screen, under About." : "Nothing is tagged with this architecture yet."}
          processes={processes} standards={standards} feedback={feedback} meta={meta} />
        {/* nothing tagged yet: a way on, never a dead end */}
        {![...processes, ...standards].some((d) => Array.isArray(d.patterns) && d.patterns.includes(id)) && (
          <p className="muted architecture-way-on">
            Look for <a href={href({ page: "search", q: entry.name })}>its name in the search</a>, which may find standards and patterns that do not carry the tag, or <a href={href({ page: "requests" })}>ask for a pattern</a> about systems built this way.
          </p>
        )}
      </div>
    </div>
  );
}
