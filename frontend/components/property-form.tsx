"use client";
import { Field, Select } from "@/components/ui";
import type { apiError } from "@/lib/api";
import { api } from "@/lib/api";
import { useApi } from "@/lib/use-api";

type Values = {
  name?: string;
  campus?: string | null;
  address?: string;
  lat?: number | null;
  lng?: number | null;
  ownershipType?: string;
  amenities?: string[];
  description?: string;
  status?: string;
  manager?: unknown;
};

/** Fields shared by create and edit. Read them back with `propertyBody`. */
export function PropertyFields({ values = {}, error }: { values?: Values; error?: ReturnType<typeof apiError> }) {
  const managers = useApi(() => api.v1.members.get({ query: { role: "property_manager", pageSize: 100 } }), []);
  const managerId = (values.manager as { id?: string } | null)?.id ?? "";
  return (
    <>
      <div className="form-grid">
        <Field label="Name" name="name" required defaultValue={values.name} error={error} />
        <Field label="Campus" name="campus" defaultValue={values.campus ?? ""} error={error} />
        <Select label="Ownership" name="ownershipType" options={["owned", "leased"]} defaultValue={values.ownershipType} error={error} />
        <Select label="Status" name="status" options={["active", "inactive"]} defaultValue={values.status ?? "active"} error={error} />
        <Field label="Latitude" name="lat" type="number" step="any" defaultValue={values.lat ?? ""} error={error} />
        <Field label="Longitude" name="lng" type="number" step="any" defaultValue={values.lng ?? ""} error={error} />
        <Select
          label="Manager"
          name="managerId"
          empty="No manager"
          defaultValue={managerId}
          options={managers.data?.data.map((m) => ({ value: m.id, label: m.name })) ?? []}
          error={error}
          key={managers.data ? "loaded" : "loading"}
        />
      </div>
      <Field label="Address" name="address" required defaultValue={values.address} error={error} />
      <Field label="Amenities" name="amenities" defaultValue={values.amenities?.join(", ")} hint="Comma separated, e.g. Wi-Fi, Air-conditioning, Washing machine. Students see these on the residence cards." error={error} />
      <Field label="Description" name="description" error={error}>
        <textarea name="description" defaultValue={values.description} />
      </Field>
    </>
  );
}

export function propertyBody(form: HTMLFormElement) {
  const f = new FormData(form);
  const s = (k: string) => String(f.get(k) ?? "").trim();
  const num = (k: string) => (s(k) === "" ? null : Number(s(k)));
  return {
    name: s("name"),
    campus: s("campus") || null,
    address: s("address"),
    lat: num("lat"),
    lng: num("lng"),
    ownershipType: s("ownershipType") as "owned" | "leased",
    status: s("status") as "active" | "inactive",
    amenities: s("amenities").split(",").map((a) => a.trim()).filter(Boolean),
    description: s("description"),
    managerId: s("managerId") || null,
  };
}
