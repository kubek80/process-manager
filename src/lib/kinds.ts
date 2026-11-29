import type { TargetKind } from "../types";

/**
 * What the two kinds of document are called for people: the data's kind "process" is a pattern
 * (the company says "pattern" for its how-to documents; the data, the API and the code keep
 * "process"). Every sentence built from a kind takes its words from here.
 */
export const KIND_NOUN: Record<TargetKind, { one: string; many: string }> = {
  process: { one: "pattern", many: "patterns" },
  standard: { one: "standard", many: "standards" },
};
/** "pattern" or "standard". */
export const kindNoun = (kind: TargetKind) => KIND_NOUN[kind].one;
/** "patterns" or "standards". */
export const kindNouns = (kind: TargetKind) => KIND_NOUN[kind].many;
