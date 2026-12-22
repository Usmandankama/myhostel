"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Done, ErrorBox, Field, Gate, Loading, Select, StatusBadge } from "@/components/ui";
import { api, call } from "@/lib/api";
import { date, dateTime, formValues, perPeriod, rm } from "@/lib/format";
import { useSession } from "@/lib/session";
import { uploadFile } from "@/lib/upload";
import { useAction, useApi } from "@/lib/use-api";

type Choice = { propertyId: string; roomTypeId: string };
const MAX_CHOICES = 3;
const EMPTY: Choice[] = Array.from({ length: MAX_CHOICES }, () => ({ propertyId: "", roomTypeId: "" }));
const ORDINAL = ["1st", "2nd", "3rd", "4th", "5th"];

/** One ranked choice: a residence, then a room type it offers. */
function ChoiceRow({ index, value, onChange, options, disabled }: {
  index: number;
  value: Choice;
  onChange: (c: Choice) => void;
  options: { value: string; label: string }[];
  disabled: boolean;
}) {
  const detail = useApi(() => (value.propertyId ? api.v1.properties({ id: value.propertyId }).get() : null), [value.propertyId]);
  const types = value.propertyId ? (detail.data?.data.roomTypes ?? []) : [];
  // Pick the first room type when a residence is chosen
  useEffect(() => {
    if (value.propertyId && !value.roomTypeId && types[0]) onChange({ ...value, roomTypeId: types[0].id });
  }, [value.propertyId, types.length]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <fieldset disabled={disabled} className="form-grid" style={{ border: 0, padding: 0, margin: 0 }}>
      <Select label={`${ORDINAL[index]} choice`} name={`property${index}`} value={value.propertyId}
        onChange={(v) => onChange({ propertyId: v, roomTypeId: "" })} options={options} empty={index === 0 ? "Choose a residence" : "Optional"} />
      <Select label="Room type" name={`roomType${index}`} value={value.roomTypeId} onChange={(v) => onChange({ ...value, roomTypeId: v })}
        options={types.map((t) => ({ value: t.id, label: `${t.name} · ${rm(t.priceFromSen)} ${perPeriod(t.billingPeriod)}` }))} empty={types.length ? undefined : "—"} />
    </fieldset>
  );
}

function ApplyForm() {
  const s = useSession();
  const params = useSearchParams();
  const isStudent = s.role === "student";
  const profile = useApi(() => (isStudent ? api.v1.me["student-profile"].get() : null), [isStudent]);
  const properties = useApi(() => (isStudent ? api.v1.properties.get({ query: { pageSize: 100 } }) : null), [isStudent]);
  const windows = useApi(() => (isStudent ? api.v1["application-windows"].get({ query: {} }) : null), [isStudent]);
  const mine = useApi(() => (isStudent ? api.v1.applications.mine.get() : null), [isStudent]);
  const [windowId, setWindowId] = useState("");
  const [choices, setChoices] = useState<Choice[]>(() => [
    { propertyId: params.get("property") ?? "", roomTypeId: params.get("roomType") ?? "" },
    ...EMPTY.slice(1),
  ]);
  const first = choices[0]!;
  const firstProperty = useApi(() => (first.propertyId ? api.v1.properties({ id: first.propertyId }).get() : null), [first.propertyId]);
  const save = useAction();
  const apply = useAction();

  const windowList = windows.data?.data ?? [];
  const win = windowList.find((w) => w.id === windowId) ?? windowList.find((w) => w.acceptingApplications) ?? windowList[0];
  const application = mine.data?.data.find((a) => a.window.id === win?.id);
  const editable = !application || application.status === "draft" || application.status === "withdrawn";

  // Show the saved choices once the application loads (unless it was withdrawn: start again from the link's choice)
  useEffect(() => {
    if (!application || application.status === "withdrawn") return;
    const saved = application.preferences.map((x) => ({ propertyId: x.property.id, roomTypeId: x.roomType.id }));
    setChoices([...saved, ...EMPTY].slice(0, MAX_CHOICES));
  }, [application?.id, application?.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  if (s.loading) return <Loading />;
  if (!s.user) return <Gate need="signin" text="Sign in or create a student account to apply. Browsing residences doesn't need an account." />;
  if (s.role !== "student") return <Gate need="student" />;

  const p = profile.data?.data;
  const pick = firstProperty.data?.data;
  const pickType = pick?.roomTypes.find((t) => t.id === first.roomTypeId) ?? pick?.roomTypes[0];
  const propertyOptions = properties.data?.data.map((x) => ({ value: x.id, label: x.name })) ?? [];
  const setChoice = (i: number, c: Choice) => setChoices((all) => all.map((x, j) => (j === i ? c : x)));

  /** Saves the choices (creating the application if needed); then submits if asked. */
  function saveApplication(andSubmit: boolean) {
    if (!win) return;
    apply.run(async () => {
      const picked = choices.filter((c) => c.propertyId);
      if (picked.some((c) => !c.roomTypeId)) throw { value: { error: { code: "CHOICE_INCOMPLETE", message: "Choose a room type for every residence you picked.", fields: {}, requestId: "" } } };
      const preferences = picked.map((c) => ({ propertyId: c.propertyId, roomTypeId: c.roomTypeId }));
      let id = application?.status === "draft" ? application.id : undefined;
      if (id) await call(api.v1.applications({ id }).patch({ preferences }));
      else id = (await call(api.v1.applications.post({ windowId: win.id, preferences }))).data.id;
      if (andSubmit) await call(api.v1.applications({ id }).submit.post());
      mine.reload();
      return andSubmit ? "Application submitted. The housing office will review it." : "Draft saved.";
    });
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const v = formValues(form);
    const file = (form.elements.namedItem("idDocument") as HTMLInputElement).files?.[0];
    await save.run(async () => {
      if (v.phone !== (s.user?.phone ?? "")) {
        await call(api.v1.me.patch({ phone: v.phone ?? null }));
      }
      const idDocumentKey = file ? await uploadFile(file, "id_document") : (p?.idDocumentKey ?? null);
      await call(
        api.v1.me["student-profile"].put({
          matricNumber: v.matricNumber ?? "",
          programme: v.programme ?? "",
          gender: (v.gender ?? "") as "male" | "female",
          emergencyContact: { name: v.ecName ?? "", phone: v.ecPhone ?? "", relationship: v.ecRelationship ?? "" },
          idDocumentKey,
        }),
      );
      profile.reload();
      await s.refresh();
      return "Profile saved.";
    });
  }

  return (
    <div className="stack" style={{ ["--gap" as string]: "28px" }}>
      <div className="stack" style={{ ["--gap" as string]: "8px" }}>
        <h1 style={{ fontSize: 36 }}>Apply for campus accommodation</h1>
        <p className="muted">Fill in your student profile, then rank up to 3 residences for the intake.</p>
      </div>
      <ErrorBox error={profile.error} />
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 340px", gap: 32, alignItems: "start" }}>
        <div className="stack" style={{ ["--gap" as string]: "24px" }}>
          <form className="card stack" onSubmit={submit} key={p?.updatedAt ?? "new"}>
            <div className="row between">
              <div className="stack" style={{ ["--gap" as string]: "4px" }}>
                <h2 style={{ fontSize: 20 }}>1. Applicant details</h2>
                <span className="small muted">Saved to your student profile (PUT /v1/me/student-profile).</span>
              </div>
              {p ? p.verified ? <span className="badge ok">Verified</span> : <span className="badge warn">Waiting for the housing office to verify</span> : <span className="badge">Not filled in</span>}
            </div>
            <div className="form-grid">
              <Field label="Full name" value={s.user?.name ?? ""} readOnly />
              <Field label="Email" value={s.user?.email ?? ""} readOnly />
              <Field label="Mobile number" name="phone" type="tel" defaultValue={s.user?.phone ?? ""} error={save.error} />
              <Field label="Matric number" name="matricNumber" required defaultValue={p?.matricNumber} error={save.error} readOnly={p?.verified} hint={p?.verified ? "Locked once verified." : undefined} />
              <Field label="Programme" name="programme" required defaultValue={p?.programme} error={save.error} />
              <Select label="Gender" name="gender" options={["female", "male"]} empty="Choose…" defaultValue={p?.gender} error={save.error} />
              <Field label="Emergency contact name" name="ecName" required defaultValue={p?.emergencyContact.name} error={save.error} />
              <Field label="Emergency contact phone" name="ecPhone" type="tel" required defaultValue={p?.emergencyContact.phone} error={save.error} />
              <Field label="Relationship" name="ecRelationship" required defaultValue={p?.emergencyContact.relationship} error={save.error} />
              <Field label="ID document (image or PDF)" name="idDocument" type="file" accept="image/jpeg,image/png,image/webp,application/pdf"
                hint={p?.idDocumentUrl ? <a href={p.idDocumentUrl} target="_blank" rel="noreferrer">View the one on file</a> : "Optional. Uploads with POST /v1/uploads."} />
            </div>
            <ErrorBox error={save.error} />
            <Done message={save.done} />
            <div><button className="btn primary" disabled={save.busy}>{save.busy ? "Saving…" : "Save profile"}</button></div>
          </form>

          <section className="card stack">
            <div className="row between">
              <div className="stack" style={{ ["--gap" as string]: "4px" }}>
                <h2 style={{ fontSize: 20 }}>2. Room preferences</h2>
                <span className="small muted">Rank up to {MAX_CHOICES} residences and room types. Your first choice comes first.</span>
              </div>
              {application && application.status !== "withdrawn" && <StatusBadge value={application.status} />}
            </div>
            <ErrorBox error={windows.error ?? mine.error} />
            {(windows.loading || mine.loading) && <Loading />}
            {!windows.loading && !win && <div className="alert info">No application window is open right now. Check back when the housing office opens the next intake.</div>}
            {win && (
              <>
                {windowList.length > 1 && (
                  <Select label="Intake" name="window" value={win.id} onChange={setWindowId} options={windowList.map((w) => ({ value: w.id, label: w.name }))} />
                )}
                <div className="small muted">
                  <strong>{win.name}</strong> · tenancy {date(win.tenancyStart)} to {date(win.tenancyEnd)} ·{" "}
                  {win.acceptingApplications ? <>applications close {dateTime(win.closesAt)}</> : <>applications open {dateTime(win.opensAt)}</>}
                </div>
                {choices.map((c, i) => (
                  <ChoiceRow key={i} index={i} value={c} onChange={(v) => setChoice(i, v)} options={propertyOptions} disabled={!editable} />
                ))}
                {application?.status === "rejected" && (
                  <div className="alert error">Not successful{application.reviewNote ? `: ${application.reviewNote}` : "."}</div>
                )}
                {application?.status === "approved" && (
                  <div className="alert ok">Approved. Watch <Link href="/my-stay">My stay</Link> for your room offer.</div>
                )}
                {(application?.status === "submitted" || application?.status === "under_review") && (
                  <div className="alert info">Submitted {dateTime(application.submittedAt)}. The housing office is reviewing it.</div>
                )}
                {application?.status === "withdrawn" && <div className="alert info">You withdrew this application. Saving again reopens it as a draft.</div>}
                <ErrorBox error={apply.error} />
                <Done message={apply.done} />
                {editable ? (
                  <div className="row">
                    <button className="btn primary" disabled={apply.busy || !win.acceptingApplications || !choices[0]!.propertyId} onClick={() => saveApplication(true)}>
                      {apply.busy ? "Working…" : "Submit application"}
                    </button>
                    <button className="btn" disabled={apply.busy || !win.acceptingApplications} onClick={() => saveApplication(false)}>Save draft</button>
                    {!p && <span className="small muted">Save your profile above before submitting.</span>}
                  </div>
                ) : (
                  application?.status !== "rejected" && (
                    <div>
                      <button className="btn danger" disabled={apply.busy} onClick={() => {
                        if (!confirm("Withdraw this application? Any offer waiting for you is declined.")) return;
                        apply.run(async () => {
                          await call(api.v1.applications({ id: application!.id }).withdraw.post());
                          mine.reload();
                          return "Application withdrawn.";
                        });
                      }}>Withdraw application</button>
                    </div>
                  )
                )}
              </>
            )}
          </section>
        </div>

        <aside className="card stack" style={{ position: "sticky", top: 90 }}>
          <span className="small muted">1st choice preview</span>
          {pick ? (
            <>
              {pick.coverPhotoUrl ? <img className="photo" src={pick.coverPhotoUrl} alt="" /> : <div className="photo">Room</div>}
              <strong>{pick.name}</strong>
              <span className="small muted">{pickType?.name}</span>
              <div className="row between"><span>Rent</span><strong>{pickType ? `${rm(pickType.priceFromSen)} ${perPeriod(pickType.billingPeriod)}` : "—"}</strong></div>
              <Link className="small" href={`/residences/${pick.id}`}>See the residence</Link>
            </>
          ) : (
            <span className="muted">Choose a residence to see it here.</span>
          )}
          <div className="row between" style={{ borderTop: "1px solid var(--line)", paddingTop: 12 }}>
            <strong>Due today to apply</strong><strong>RM 0.00</strong>
          </div>
          {win && (
            <div className="stack small" style={{ ["--gap" as string]: "6px" }}>
              <span className="muted">Due within {win.paymentDueDays} {win.paymentDueDays === 1 ? "day" : "days"} of accepting an offer</span>
              <div className="row between"><span>Deposit</span><span>{rm(win.depositSen)}</span></div>
              <div className="row between"><span>Reservation fee</span><span>{rm(win.reservationFeeSen)}</span></div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

export default function ApplyPage() {
  return (
    <main className="wrap page">
      <Suspense>
        <ApplyForm />
      </Suspense>
    </main>
  );
}
