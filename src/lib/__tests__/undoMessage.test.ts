import { describe, expect, it, vi } from "vitest";
import { editNotice } from "../../components/Editing";
import { notify } from "../../components/ui";

// A message's Undo undoes its own action or is gone: the change that made the message passes, the
// next change of the draft takes the message away (EditSession calls `draftChanged` after every one).
describe("a message that carries Undo", () => {
  it("stays through the change that made it and goes at the next one", () => {
    const gone = vi.spyOn(notify, "dismiss");
    const id = editNotice.info("Requirement R-1 deleted.", { label: "Undo", run: () => {} });
    editNotice.draftChanged(); // the delete itself
    expect(gone).not.toHaveBeenCalledWith(id);
    editNotice.draftChanged(); // the author goes on typing
    expect(gone).toHaveBeenCalledWith(id);
    gone.mockRestore();
  });
  it("a message without Undo is not ended by a change", () => {
    const gone = vi.spyOn(notify, "dismiss");
    const id = editNotice.info("Answer “Yes” added.");
    editNotice.draftChanged();
    editNotice.draftChanged();
    expect(gone).not.toHaveBeenCalledWith(id);
    gone.mockRestore();
  });
});
