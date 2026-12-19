"use client";
import { useState } from "react";

export interface SearchValues {
  q: string;
  campus: string;
  ownershipType: string;
}

export function SearchIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <circle cx="8.5" cy="8.5" r="6" stroke="currentColor" strokeWidth="2.2" />
      <path d="M13 13l4.5 4.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

function TextSeg({ label, name, placeholder, value, onChange, autoFocus }: {
  label: string; name: string; placeholder: string; value: string; onChange: (v: string) => void; autoFocus?: boolean;
}) {
  return (
    <label className="seg">
      <span className="seg-label">{label}</span>
      <input
        type="search"
        name={name}
        placeholder={placeholder}
        value={value}
        autoComplete="off"
        spellCheck={false}
        autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && value && (e.preventDefault(), onChange(""))}
      />
      {value && (
        <button type="button" className="clear" aria-label={`Clear ${label.toLowerCase()}`} onClick={(e) => { onChange(""); (e.currentTarget.previousElementSibling as HTMLInputElement | null)?.focus(); }}>
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 1.5l7 7m0-7l-7 7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        </button>
      )}
    </label>
  );
}

/** The residence search pill: name/address, campus and on/off campus. */
export function SearchBar({ initial, onSearch, size = "lg" }: {
  initial?: Partial<SearchValues>;
  onSearch: (v: SearchValues) => void;
  size?: "lg" | "md";
}) {
  const [v, setV] = useState<SearchValues>({ q: "", campus: "", ownershipType: "", ...initial });
  const set = (k: keyof SearchValues) => (value: string) => setV((x) => ({ ...x, [k]: value }));

  return (
    <form
      role="search"
      className={`searchbar ${size}`}
      onSubmit={(e) => {
        e.preventDefault();
        onSearch({ q: v.q.trim(), campus: v.campus.trim(), ownershipType: v.ownershipType });
      }}
    >
      <TextSeg label="Residence" name="q" placeholder="Name or address" value={v.q} onChange={set("q")} />
      <TextSeg label="Campus" name="campus" placeholder="Any campus" value={v.campus} onChange={set("campus")} />
      <label className="seg select">
        <span className="seg-label">Type</span>
        <select name="ownershipType" value={v.ownershipType} data-empty={v.ownershipType === ""} onChange={(e) => {
          set("ownershipType")(e.target.value);
        }}>
          <option value="">On or off campus</option>
          <option value="owned">On campus · university owned</option>
          <option value="leased">Off campus · head-leased</option>
        </select>
      </label>
      <button className="btn primary go">
        <SearchIcon />
        Search
      </button>
    </form>
  );
}

/** Builds the /search query string, dropping empty values. */
export function searchQuery(v: Partial<SearchValues>) {
  const q = new URLSearchParams();
  for (const [k, val] of Object.entries(v)) if (val) q.set(k, val);
  return q.toString();
}
