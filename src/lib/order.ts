/**
 * The one order of names and titles in the app: numbers inside a name count by their value ("rules
 * 29" before "rules 279", "copy 8" before "copy 64"), capitals and accents do not decide before the
 * letters do, and the language is fixed, not the browser's, so everybody sees the same order.
 */
const COLLATOR = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

export const compareNames = (a: string | undefined | null, b: string | undefined | null): number => COLLATOR.compare(a ?? "", b ?? "");
