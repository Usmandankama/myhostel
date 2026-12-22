import { t, type Static } from "elysia";
import { DateOnly, DateTime, Uuid, iso, isoOrNull, oneOf } from "../../lib/http";
import { INVOICE_ITEM_KINDS, PAYMENT_METHODS, type Invoice, type Payment } from "../../models";
import { BookingStatusSchema, InvoiceSummarySchema, StudentRefSchema, toInvoiceSummary, toStudentRef } from "../bookings/schemas";

// Response shapes for the Payments milestone, and the functions that build them.

export const PaymentMethodSchema = oneOf(PAYMENT_METHODS);

const NamedRef = t.Object({ id: Uuid, name: t.String() });

export const PaymentSchema = t.Object({
  id: Uuid,
  amountSen: t.Integer(),
  method: PaymentMethodSchema,
  /** Receipt, transfer or cheque number. */
  reference: t.Nullable(t.String()),
  /** The day the money was received. */
  paidOn: DateOnly,
  recordedBy: t.Nullable(NamedRef),
  /** Set if the payment was taken back; it no longer counts towards the invoice. */
  voidedAt: t.Nullable(DateTime),
  voidReason: t.Nullable(t.String()),
  createdAt: DateTime,
});

/** Needs `recordedBy` loaded. */
export const toPayment = (p: Payment): Static<typeof PaymentSchema> => ({
  id: p.id,
  amountSen: p.amountSen,
  method: p.method,
  reference: p.reference ?? null,
  paidOn: p.paidOn,
  recordedBy: p.recordedBy ? { id: p.recordedBy.id, name: p.recordedBy.name } : null,
  voidedAt: isoOrNull(p.voidedAt),
  voidReason: p.voidReason ?? null,
  createdAt: iso(p.createdAt),
});

export const InvoiceSchema = t.Composite([
  InvoiceSummarySchema,
  t.Object({
    items: t.Array(t.Object({ kind: oneOf(INVOICE_ITEM_KINDS), amountSen: t.Integer() })),
    student: StudentRefSchema,
    booking: t.Object({ id: Uuid, status: BookingStatusSchema, startDate: DateOnly, endDate: DateOnly }),
    room: t.Object({ id: Uuid, number: t.String(), property: NamedRef }),
    createdAt: DateTime,
    updatedAt: DateTime,
  }),
]);

/** Needs `booking` loaded, with `student` (and `studentProfiles`) and `room` (block, property). */
export const toInvoice = (i: Invoice): Static<typeof InvoiceSchema> => {
  const b = i.booking!;
  const room = b.room!;
  const property = room.block!.property!;
  return {
    ...toInvoiceSummary(i),
    items: i.items.map((x) => ({ kind: x.kind, amountSen: x.amountSen })),
    student: toStudentRef(b.student!),
    booking: { id: b.id, status: b.status, startDate: b.startDate, endDate: b.endDate },
    room: { id: room.id, number: room.number, property: { id: property.id, name: property.name } },
    createdAt: iso(i.createdAt),
    updatedAt: iso(i.updatedAt),
  };
};

export const InvoiceDetailSchema = t.Composite([
  InvoiceSchema,
  t.Object({
    /** Oldest first, voided ones included. */
    payments: t.Array(PaymentSchema),
  }),
]);

/** Needs `payments` (with `recordedBy`) loaded too. */
export const toInvoiceDetail = (i: Invoice): Static<typeof InvoiceDetailSchema> => ({
  ...toInvoice(i),
  payments: i.payments!.map(toPayment),
});
