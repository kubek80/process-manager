import { useRef, type KeyboardEvent } from "react";
import { tabAfterKey } from "../lib/listTabs";

/**
 * The one behaviour of every set of tabs in the app (a pattern's and a standard's page, Teams and
 * Tools): a named `tablist`, one Tab stop (the chosen tab), the arrow keys with Home and End move
 * and choose (`tabAfterKey`), each tab says whether it is chosen and which panel it controls, and
 * the panel is a `tabpanel` named by its tab. Where the tabs are addresses they stay addresses:
 * `onChoose` says whether the keyboard chose (then the address is changed in place).
 */
export function useTabs<K extends string>({ keys, current, onChoose, id }: {
  keys: readonly K[]; current: K; id: string;
  onChoose: (k: K, byKey: boolean) => void;
}) {
  const refs = useRef<Partial<Record<K, HTMLElement | null>>>({});
  const onKeyDown = (e: KeyboardEvent) => {
    const to = tabAfterKey(keys, current, e.key);
    if (!to) return;
    e.preventDefault();
    if (to !== current) onChoose(to, true);
    refs.current[to]?.focus();
  };
  const tabId = (k: K) => `${id}-tab-${k}`;
  return {
    list: { role: "tablist" as const, onKeyDown },
    tab: (k: K) => ({
      ref: (el: HTMLElement | null) => { refs.current[k] = el; },
      role: "tab" as const, id: tabId(k), "aria-selected": k === current, "aria-controls": `${id}-panel`, tabIndex: k === current ? 0 : -1,
      onClick: () => onChoose(k, false),
    }),
    panel: { role: "tabpanel" as const, id: `${id}-panel`, "aria-labelledby": tabId(current) },
  };
}
