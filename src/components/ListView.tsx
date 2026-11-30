import { useState } from "react";
import { ArrowUpRight, Check, Plus, ChevronDown, ChevronRight, Clock, CornerDownRight, ExternalLink, Flag, RotateCcw, Workflow } from "lucide-react";
import type { Feedback, Process, Step } from "../types";
import { openCount } from "./Feedback";
import { LANE_COLORS, STEP_META } from "../lib/stepMeta";
import { go } from "../lib/store";
import { TypeIcon } from "./ui";
import { Resources } from "./Resources";
import { StepTool } from "./StepTool";
import { ServiceBox } from "./ServiceBox";
import { useCatalog } from "../lib/catalog";
import { serviceOf } from "../lib/services";

export function StepBody({ step, process, all, onSelect, compact, service = true }: {
  step: Step; process: Process; all: Process[]; onSelect?: (id: string) => void; compact?: boolean;
  /** The box of the service the step requests; left out where the same box is already on the screen. */
  service?: boolean;
}) {
  const sub = step.subProcessId ? all.find((p) => p.id === step.subProcessId) : undefined;
  // the service's request form is offered first; the step's own link only when it leads elsewhere
  const { catalog } = useCatalog();
  const serviceForm = serviceOf(catalog, step.service)?.form;
  const [open, setOpen] = useState(false);
  const num = (id: string) => process.steps.findIndex((s) => s.id === id) + 1;
  const title = (id: string) => process.steps.find((s) => s.id === id)?.title ?? id;
  return (
    <div className="step-body">
      {step.description && <p className="step-desc typed">{step.description}</p>}
      {!!step.instructions?.length && (
        <ol className="instructions">
          {step.instructions.map((ins, i) => <li key={i}><span>{String.fromCharCode(97 + i)}</span>{ins}</li>)}
        </ol>
      )}
      {step.service && service && <ServiceBox id={step.service} />}
      {step.url && step.url !== serviceForm && (
        <a className="btn link-btn" href={step.url} target="_blank" rel="noopener noreferrer">
          <ExternalLink size={15} />{step.urlLabel ?? "Open link"}
        </a>
      )}
      {step.subProcessId && (
        <div className="subproc">
          <div className="subproc-head">
            <Workflow size={16} />
            <div>
              <span className="muted small">Sub-pattern</span>
              <strong>{sub?.title ?? step.subProcessId}</strong>
            </div>
            {sub && <button className="btn small ghost" onClick={() => setOpen(!open)}>{open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}{sub.steps.length} steps</button>}
            {sub && <button className="btn small" onClick={() => go({ page: "process", id: sub.id, tab: "list" })}>Open<ArrowUpRight size={14} /></button>}
          </div>
          {!sub && <p className="muted small">This pattern has not been described yet.</p>}
          {sub && open && (
            <ol className="subproc-steps">
              {sub.steps.map((s, i) => (
                <li key={s.id}>
                  <span className="n">{i + 1}</span><TypeIcon type={s.type} size={20} />
                  <span>{s.title}</span>
                  <em>{sub.actors.find((a) => a.id === s.actor)?.name}</em>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
      {!!step.resources?.length && <Resources list={step.resources} compact />}
      {step.outcome && <p className="outcome"><Flag size={14} /><span><b>You get:</b> {step.outcome}</span></p>}
      {!compact && (
        <div className="then">
          {step.next.length === 0 && <span className="then-end"><Check size={13} />End of the pattern</span>}
          {step.next.map((n) => (
            <button key={n.to} className="then-link" onClick={() => onSelect?.(n.to)}>
              <CornerDownRight size={13} />
              {n.label && <b>{n.label}</b>}
              <span>{num(n.to) <= num(step.id) ? "back to" : "then"} step {num(n.to)}: {title(n.to)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * The checklist of the reader's page: every step in order, the reader's own ones to tick off.
 * `print`: the paper version - every step with all its instructions, nothing to switch.
 */
export function ListView({ process, all, done, toggle, reset, selectedId, onSelect, feedback, onReport, print }: {
  process: Process; all: Process[]; feedback: Feedback[]; onReport: (id: string) => void; done: Set<string>; toggle: (id: string) => void; reset: () => void;
  selectedId: string | null; onSelect: (id: string) => void; print?: boolean;
}) {
  const [mineOnly, setOnlyMine] = useState(false);
  const onlyMine = mineOnly && !print;
  const mine = process.steps.filter((s) => s.actor === "me");
  const mineDone = mine.filter((s) => done.has(s.id)).length;
  const laneIdx = (id: string) => Math.max(0, process.actors.findIndex((a) => a.id === id));

  return (
    <div className={`list-view ${print ? "print-list" : ""}`}>
      {!print && <div className="list-bar">
        <div className="progress">
          <div className="progress-text"><strong>{mineDone} of {mine.length}</strong> of your steps done</div>
          <div className="progress-track"><span style={{ width: `${mine.length ? (mineDone / mine.length) * 100 : 0}%` }} /></div>
        </div>
        <label className="switch">
          <input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} />
          <span className="switch-ui" />Only my steps
        </label>
        {done.size > 0 && <button className="btn small ghost" onClick={reset}><RotateCcw size={14} />Reset ticks</button>}
      </div>}

      <ol className="steps">
        {process.steps.map((s, i) => {
          const isMine = s.actor === "me";
          if (onlyMine && !isMine) return null;
          const actor = process.actors[laneIdx(s.actor)];
          const meta = STEP_META[s.type];
          return (
            <li key={s.id} id={print ? undefined : `step-${s.id}`}
              className={`step ${isMine ? "mine" : "other"} ${done.has(s.id) ? "done" : ""} ${selectedId === s.id ? "selected" : ""}`}
              style={{ "--c": meta.color, "--c-bg": meta.tile, "--lane": LANE_COLORS[laneIdx(s.actor) % LANE_COLORS.length] } as React.CSSProperties}>
              <div className="step-rail"><span className="step-num">{i + 1}</span></div>
              <div className="step-card">
                <div className="step-head">
                  <TypeIcon type={s.type} size={isMine ? 40 : 32} />
                  <button className="step-titles" onClick={() => onSelect(s.id)}>
                    <span className="step-kicker">
                      <span className="who">{isMine ? "You" : actor?.name}</span>
                      <span>{meta.label}</span>
                      {s.tool && <StepTool id={s.tool} size={13} />}
                      {s.duration && <span><Clock size={11} />{s.duration}</span>}
                    </span>
                    <span className="step-title">{s.title}</span>
                  </button>
                  <button className={`report ${openCount(feedback, s.id) ? "has" : ""}`} onClick={() => onReport(s.id)}
                    title={openCount(feedback, s.id) ? `${openCount(feedback, s.id)} open feedback` : "Report a problem with this step"}
                    aria-label={`${openCount(feedback, s.id) ? `${openCount(feedback, s.id)} open feedback` : "Report a problem"} on step ${i + 1}: ${s.title}`}>
                    <Flag size={14} />{openCount(feedback, s.id) || ""}
                  </button>
                  {isMine
                    ? <button className={`tick ${done.has(s.id) ? "on" : ""}`} onClick={() => toggle(s.id)} aria-pressed={done.has(s.id)} aria-label={`Mark as done: ${s.title}`}><Check size={16} strokeWidth={3} /></button>
                    : <span className="waiting">{s.type === "automation" ? "Automatic" : "Not you"}</span>}
                </div>
                <StepBody step={isMine || print ? s : { ...s, instructions: undefined }} process={process} all={all} onSelect={onSelect} />
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
