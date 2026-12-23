import type { Transaction } from "sequelize";
import { audit, notify, type ActorContext } from "../../lib/audit";
import type { Booking, University } from "../../models";
import { voidInvoices } from "../payments/service";

/** Cancels a booking that hasn't been checked in, voids its invoices and tells the student. The caller holds the booking's lock. */
export async function cancelBooking(ctx: ActorContext & { university: University }, booking: Booking, reason: string, transaction: Transaction) {
  const before = booking.status;
  await booking.update({ status: "cancelled", cancelledAt: new Date(), cancelReason: reason, nextRentOn: null }, { transaction });
  await voidInvoices(ctx, booking, transaction);
  await audit(
    ctx,
    {
      action: "booking.cancelled",
      entityType: "booking",
      entityId: booking.id,
      changes: { status: [before, "cancelled"], cancelReason: reason },
    },
    transaction,
  );
  await notify(
    booking.studentId,
    ctx.university.id,
    { type: "booking.cancelled", title: "Your booking was cancelled", body: reason, link: "/my-stay" },
    transaction,
  );
}
