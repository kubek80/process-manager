import { Modal, whileViewing } from "./ui";
import { useChangeBlocked } from "../lib/session";

/**
 * Two people writing a skill's extra guidance at once: the second save is refused, and this says
 * what is there now beside what the person wrote, in the family of the draft's conflict dialog.
 * Nothing typed is lost: Keep editing goes back to the text, Use theirs takes what is stored, Save
 * mine over theirs saves the person's text from what is stored now.
 */
export function GuidanceConflict({ word, mine, theirs, onKeep, onTheirs, onMine }: {
  word: string; mine: string; theirs: string;
  onKeep: () => void; onTheirs: () => void; onMine: () => void;
}) {
  const blocked = useChangeBlocked();
  return (
    <Modal title="Somebody else changed the guidance" wide onClose={onKeep}
      subtitle={`While you were writing, somebody else saved other extra guidance for this ${word}. Yours is still here and not saved.`}
      footer={<><span className="spacer" />
        <button className="btn" onClick={onKeep} data-autofocus="">Keep editing</button>
        <button className="btn" onClick={onTheirs}>Use theirs</button>
        <button className="btn primary danger" {...whileViewing(blocked).props} onClick={onMine}>Save mine over theirs</button></>}>
      <div className="guidance-conflict">
        <section aria-labelledby="gc-theirs"><h3 id="gc-theirs" className="mini-title">What is saved now</h3>
          {theirs.trim() ? <pre className="skill-content">{theirs}</pre> : <p className="muted">No extra guidance: they removed it.</p>}</section>
        <section aria-labelledby="gc-mine"><h3 id="gc-mine" className="mini-title">What you wrote</h3>
          {mine.trim() ? <pre className="skill-content">{mine}</pre> : <p className="muted">Nothing: you removed it.</p>}</section>
      </div>
    </Modal>
  );
}
