import { ArrowLeft, ArrowRight, PencilLine, Shapes } from "lucide-react";
import type { FeedbackByTarget, Process, Standard } from "../types";
import { useCatalog } from "../lib/catalog";
import { canCreate, canManageLists } from "../lib/rights";
import { search } from "../lib/search";
import { usePerms } from "../lib/session";
import type { MetaByKind } from "../lib/sorting";
import { href } from "../lib/store";
import { GroupDocs } from "./GroupPage";
import "../group.css";

/**
 * The page of one architecture (a way systems are built, such as event-driven): a sibling of the
 * page of a pillar. Its name, other names and description, and the patterns and standards tagged
 * with it through `GroupDocs` (the same search, cards and draft rule as every list). It is a tag:
 * the page says what is about systems built that way, never what is meant only for them.
 */
export function ArchitecturePage({ id, processes, standards, feedback, meta }: {
  id: string; processes: Process[]; standards: Standard[]; feedback?: FeedbackByTarget; meta?: MetaByKind;
}) {
  const { catalog } = useCatalog();
  const perms = usePerms();
  const entry = (catalog.patterns ?? []).find((p) => p.id === id)!;
  const also = (entry.alsoCalled ?? []).filter((a) => a.trim());
  // a link to a list narrowed to it only when that list has something (what this person may see)
  const tagged = search({ processes, standards, catalog, filters: { pattern: [id] }, drafts: true }).results;
  const tools = [
    ...(tagged.some((r) => r.kind === "process") ? [<a key="p" className="btn small" href={href({ page: "library", pattern: [id] })}>Patterns tagged with it<ArrowRight size={14} aria-hidden="true" /></a>] : []),
    ...(tagged.some((r) => r.kind === "standard") ? [<a key="s" className="btn small" href={href({ page: "standards", pattern: [id] })}>Standards tagged with it<ArrowRight size={14} aria-hidden="true" /></a>] : []),
  ];
  // how a document is tagged is said only to whoever can write one
  const writes = canCreate(perms, "process") || canCreate(perms, "standard");
  return (
    <div className="page group-page cluster-page architecture-page" data-group="architecture">
      <a className="back" href={href({ page: "catalog", list: "patterns", id })}><ArrowLeft size={16} aria-hidden="true" />Tools</a>
      <header className="group-head">
        <div className="group-kicker">
          <span className="group-kind"><Shapes size={14} aria-hidden="true" />Architecture</span>
        </div>
        <div className="group-title-row">
          <h1>{entry.name}</h1>
          {canManageLists(perms) && <a className="btn" href={href({ page: "admin", section: "lists", list: "patterns", id })}><PencilLine size={15} aria-hidden="true" />Edit in Admin › Tools</a>}
        </div>
        {also.length > 0 && <p className="group-part">Also called {also.join(", ")}</p>}
        {entry.description?.trim()
          ? <p className="lead group-lead">{entry.description}</p>
          : <p className="muted group-lead">No description yet.</p>}
      </header>
      <div className="group-body architecture-body">
        <GroupDocs filters={{ pattern: [id] }} heading="Patterns and standards about systems built this way" tools={tools}
          empty={writes ? "Nothing is tagged with this architecture yet. A pattern or standard is tagged on its editing screen, under About." : "Nothing is tagged with this architecture yet."}
          processes={processes} standards={standards} feedback={feedback} meta={meta} />
      </div>
    </div>
  );
}
