import { compareNames } from "./order";
import type { Catalog, PatternEntry } from "../types";
import { otherNameClashes, pathsOf, pathTitle, pathWords } from "./paths";
import { findsWords } from "./services";

/**
 * The architecture patterns (microservices, event-driven…): a list an organisation fills itself,
 * and on a process or standard a tag (`"patterns"`): it is about systems built that way. Unlike the
 * path, a pattern never means "meant only for": a document without patterns is simply not tagged,
 * and nothing is hidden from anybody because of them. Their names and other names are found by the
 * word search (`patternWords`) and, on the server, by the chunk text (`docs.PatternNames`).
 */

/** "Architecture pattern" for one, "Architecture patterns" for the list: the words readers see. */
export const PATTERN_WORDS = { one: "architecture", many: "architectures" } as const;

/** The words a pattern is found by: its name and its other names ("EDA" finds what is tagged Event-driven). */
export const patternWords = (entry: Pick<PatternEntry, "name" | "alsoCalled">): string[] => pathWords(entry);

/** A pattern with its other names, for a tooltip: "Event-driven, also called event-based or EDA". */
export const patternTitle = (entry: Pick<PatternEntry, "name" | "alsoCalled">): string => pathTitle(entry);

/** The patterns a document names, in the order of the list; an id the list does not have under its id, after the others. */
/** The architectures of a document by name (`compareNames`): one order in the head, the preview, the fold's summary and the skill. */
export const patternsOf = (list: PatternEntry[] | undefined, ids: unknown): PatternEntry[] => [...pathsOf<PatternEntry>(list, ids)].sort((a, b) => compareNames(a.name, b.name));

/** The patterns of a document in words, by name: "Event-driven, Microservices"; "" when it names none. */
export const patternLabel = (c: Pick<Catalog, "patterns">, ids: unknown): string => patternsOf(c.patterns, ids).map((e) => e.name).join(", ");
/** The name of the fact in the head of a page: "Architecture" for one, "Architectures" for several (the filter is always "Architecture"). */
export const patternFactName = (n: number): string => (n === 1 ? "Architecture" : "Architectures");

/** Other names that two patterns claim, or that are another pattern's name (see `otherNameClashes`). */
export const patternNameClashes = (patterns: PatternEntry[] | undefined) => otherNameClashes(patterns, { one: PATTERN_WORDS.one, many: PATTERN_WORDS.many }, true);

/**
 * The architectures whose name or one of its other names the words start ("EDA" finds Event-driven,
 * "event" too), by name: the search names them as it names services, each leading to its page.
 */
export const findArchitectures = (c: Pick<Catalog, "patterns">, q: string | undefined): PatternEntry[] =>
  (q ?? "").trim() ? (c.patterns ?? []).filter((p) => findsWords(q!, [p.name, ...(p.alsoCalled ?? [])].join(" "))).sort((a, b) => compareNames(a.name, b.name)) : [];
