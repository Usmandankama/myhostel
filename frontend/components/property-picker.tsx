"use client";
import { api } from "@/lib/api";
import { useApi } from "@/lib/use-api";

/** All properties of the university, for selects. */
export function useProperties() {
  return useApi(() => api.v1.properties.get({ query: { pageSize: 100, sort: "name" } }), []);
}

export function PropertyCheckboxes({ name, selected }: { name: string; selected?: string[] }) {
  const props = useProperties();
  return (
    <fieldset className="stack small" style={{ border: "1px solid var(--line)", borderRadius: 10, padding: 12, ["--gap" as string]: "6px", margin: 0 }}>
      <legend style={{ fontWeight: 600, padding: "0 4px" }}>Properties (for property managers)</legend>
      {props.data?.data.map((p) => (
        <label key={p.id} className="check">
          <input type="checkbox" name={name} value={p.id} defaultChecked={selected?.includes(p.id)} /> {p.name}
        </label>
      ))}
    </fieldset>
  );
}
