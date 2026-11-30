import { Search } from "lucide-react";

/**
 * The one small part for choosing from a list of entries by typing (the service a step requests,
 * the architectures of a document): a box that finds by name and the other names people use
 * (`findsWords`), and how many of how many are shown. What is chosen always stays shown.
 */
export function FindBox({ value, onChange, label, placeholder, shown, total }: {
  value: string; onChange: (v: string) => void; label: string; placeholder: string; shown: number; total: number;
}) {
  return (
    <div className="find-box">
      <Search size={15} aria-hidden="true" />
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} placeholder={placeholder}
        onKeyDown={(e) => { if (e.key === "Escape" && value) { e.preventDefault(); e.stopPropagation(); onChange(""); } }} />
      {value.trim() && <span className="muted small find-count">{shown === 0 ? "None found" : `${shown} of ${total}`}</span>}
    </div>
  );
}
