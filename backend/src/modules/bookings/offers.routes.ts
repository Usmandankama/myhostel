import { Elysia, t } from "elysia";
import { Op, type Transaction } from "sequelize";
import { sequelize } from "../../db/sequelize";
import { audit, notify } from "../../lib/audit";
import { conflict, notFound } from "../../lib/errors";
import { IdParams, Uuid, dataOf, errorResponses } from "../../lib/http";
import { ADMIN, STUDENT, auth } from "../../middleware/auth";
import { requestMeta } from "../../middleware/request-meta";
import { Application, ApplicationWindow, Booking, Offer, RoomType, LIVE_BOOKING_STATUSES } from "../../models";
import { todayIn } from "../../lib/dates";
import { firstRentOn } from "../payments/rent";
import { billBooking } from "../payments/service";
import { assertRoomCanBeGiven, bookingInclude, expireOffers, lockRoom, offerInclude, studentProfile, tenancyOf } from "./rules";
import { BookingSchema, OfferSchema, OfferStatusSchema, toBooking, toOffer } from "./schemas";

const HOUR = 60 * 60 * 1000;

async function load(universityId: string, id: string, transaction?: Transaction) {
  const offer = await Offer.findOne({ where: { id, universityId }, include: offerInclude, transaction });
  if (!offer) throw notFound("This offer");
  return offer;
}

/** Locks one of the student's own offers; anyone else's is "not found". */
async function lockOwn(universityId: string, id: string, studentId: string, transaction: Transaction) {
  const offer = await Offer.findOne({ where: { id, universityId }, lock: transaction.LOCK.UPDATE, transaction });
  const application = offer && (await Application.findByPk(offer.applicationId, { transaction }));
  if (!offer || application?.studentId !== studentId) throw notFound("This offer");
  return { offer, application };
}

function assertPending(offer: Offer) {
  const status = offer.effectiveStatus();
  if (status === "expired") throw conflict("OFFER_EXPIRED", "This offer has expired. Contact the housing office.");
  if (status !== "pending") throw conflict("OFFER_NOT_PENDING", `You've already ${status} this offer.`);
}

export const offerRoutes = new Elysia({ prefix: "/offers", tags: ["Offers"] })
  .use(requestMeta)
  .use(auth)
  .guard({ response: errorResponses })

  .post(
    "",
    async ({ user, university, meta, body, set }) => {
      const id = await sequelize.transaction(async (transaction) => {
        await expireOffers(university.id, transaction);
        const application = await Application.findOne({
          where: { id: body.applicationId, universityId: university.id },
          lock: transaction.LOCK.UPDATE,
          transaction,
        });
        if (!application) throw notFound("This application");
        if (application.status !== "approved") {
          throw conflict("APPLICATION_NOT_APPROVED", `This application is ${application.status}; approve it before offering a room.`);
        }
        if (await Offer.count({ where: { applicationId: application.id, status: "pending" }, transaction })) {
          throw conflict("OFFER_PENDING", "This student already has an offer waiting for an answer.");
        }
        const booked = await Booking.count({
          where: { status: { [Op.in]: [...LIVE_BOOKING_STATUSES] } },
          include: [{ model: Offer, as: "offer", required: true, where: { applicationId: application.id } }],
          transaction,
        });
        if (booked) throw conflict("ALREADY_BOOKED", "This student already has a booking from this application.");

        const window = (await ApplicationWindow.findByPk(application.windowId, { transaction }))!;
        const room = await lockRoom(university.id, body.roomId, transaction);
        const profile = await studentProfile(university.id, application.studentId, transaction);
        await assertRoomCanBeGiven(room.id, profile?.gender ?? null, tenancyOf(window), transaction);

        const offer = await Offer.create(
          {
            universityId: university.id,
            applicationId: application.id,
            roomId: room.id,
            expiresAt: new Date(Date.now() + window.offerExpiryHours * HOUR),
          },
          { transaction },
        );
        await audit(
          { user, university, meta },
          {
            action: "offer.created",
            entityType: "offer",
            entityId: offer.id,
            changes: { applicationId: application.id, roomId: room.id, expiresAt: offer.expiresAt.toISOString() },
          },
          transaction,
        );
        await notify(
          application.studentId,
          university.id,
          {
            type: "offer.created",
            title: "You've been offered a room",
            body: `Accept it by ${offer.expiresAt.toLocaleString("en-GB", { timeZone: university.timezone, dateStyle: "medium", timeStyle: "short" })} or it will be given to someone else.`,
            link: "/my-stay",
          },
          transaction,
        );
        return offer.id;
      });
      set.status = 201;
      return { data: toOffer(await load(university.id, id)) };
    },
    {
      member: ADMIN,
      body: t.Object({ applicationId: Uuid, roomId: Uuid }),
      response: { 201: dataOf(OfferSchema) },
      detail: {
        summary: "Offer a room to an approved application",
        description:
          "The offer holds a bed until the student answers or it expires (after the window's `offerExpiryHours`). " +
          "409 APPLICATION_NOT_APPROVED, OFFER_PENDING (one at a time), ALREADY_BOOKED, ROOM_UNAVAILABLE (maintenance, blocked, inactive property or no free bed), " +
          "GENDER_MISMATCH (the block is for the other gender) or LEASE_ENDS_TOO_SOON (the property's head lease doesn't cover the tenancy). " +
          "GET /v1/applications/:id/rooms lists rooms that pass these checks.",
      },
    },
  )

  .get(
    "/mine",
    async ({ user, university, query }) => {
      await expireOffers(university.id);
      const offers = await Offer.findAll({
        where: { universityId: university.id, ...(query.status && { status: query.status }), "$application.student_id$": user.id },
        include: offerInclude,
        order: [["createdAt", "DESC"]],
      });
      return { data: offers.map(toOffer) };
    },
    {
      member: STUDENT,
      query: t.Object({ status: t.Optional(OfferStatusSchema) }),
      response: dataOf(t.Array(OfferSchema)),
      detail: { summary: "The signed-in student's offers, newest first" },
    },
  )

  .post(
    "/:id/accept",
    async ({ user, university, meta, params, set }) => {
      const bookingId = await sequelize.transaction(async (transaction) => {
        const { offer, application } = await lockOwn(university.id, params.id, user.id, transaction);
        assertPending(offer);
        if (application.status !== "approved") throw conflict("OFFER_NOT_PENDING", `Your application is ${application.status}.`);

        const window = (await ApplicationWindow.findByPk(application.windowId, { transaction }))!;
        const tenancy = tenancyOf(window);
        // One student, one bed at a time: serialise their accepts
        await sequelize.query("SELECT pg_advisory_xact_lock(hashtext(:key))", { replacements: { key: `booking:${user.id}` }, transaction });
        const clash = await Booking.findOne({
          where: {
            studentId: user.id,
            status: { [Op.in]: [...LIVE_BOOKING_STATUSES] },
            startDate: { [Op.lt]: tenancy.end },
            endDate: { [Op.gt]: tenancy.start },
          },
          transaction,
        });
        if (clash) throw conflict("ALREADY_BOOKED", `You already have a booking from ${clash.startDate} to ${clash.endDate}.`);

        const room = await lockRoom(university.id, offer.roomId, transaction);
        const roomType = (await RoomType.findByPk(room.roomTypeId, { transaction }))!;
        const profile = await studentProfile(university.id, user.id, transaction);
        // The room may have gone into maintenance since; this offer's own bed doesn't count against it
        await assertRoomCanBeGiven(offer.roomId, profile?.gender ?? null, tenancy, transaction, offer.id);

        await offer.update({ status: "accepted", respondedAt: new Date() }, { transaction });
        const rent = { rentSen: room.priceOverrideSen ?? roomType.basePriceSen, rentPeriod: roomType.billingPeriod };
        const booking = await Booking.create(
          {
            universityId: university.id,
            offerId: offer.id,
            studentId: user.id,
            roomId: offer.roomId,
            startDate: tenancy.start,
            endDate: tenancy.end,
            ...rent,
            nextRentOn: firstRentOn(rent, tenancy, todayIn(university.timezone)),
          },
          { transaction },
        );
        await audit(
          { user, university, meta },
          {
            action: "offer.accepted",
            entityType: "offer",
            entityId: offer.id,
            changes: { status: ["pending", "accepted"], bookingId: booking.id },
          },
          transaction,
        );
        await audit(
          { user, university, meta },
          {
            action: "booking.created",
            entityType: "booking",
            entityId: booking.id,
            changes: { roomId: booking.roomId, startDate: booking.startDate, endDate: booking.endDate, status: booking.status, ...rent },
          },
          transaction,
        );
        await billBooking({ user, university, meta }, booking, window, transaction);
        return booking.id;
      });
      const booking = await Booking.findByPk(bookingId, { include: bookingInclude(university.id) });
      set.status = 201;
      return { data: toBooking(booking!) };
    },
    {
      member: STUDENT,
      params: IdParams,
      response: { 201: dataOf(BookingSchema) },
      detail: {
        summary: "Accept an offer",
        description:
          "Creates a booking in `pending_payment` for the window's tenancy dates, with an invoice for the deposit and reservation fee, due after the window's `paymentDueDays`. " +
          "If both are zero there's no invoice and the booking is `confirmed` at once. The room's price is fixed as the rent, billed once the booking is confirmed. 409 OFFER_EXPIRED, OFFER_NOT_PENDING, ALREADY_BOOKED (another booking overlaps), " +
          "or ROOM_UNAVAILABLE if the room has been taken out of use since it was offered.",
      },
    },
  )

  .post(
    "/:id/decline",
    async ({ user, university, meta, params }) => {
      await sequelize.transaction(async (transaction) => {
        const { offer } = await lockOwn(university.id, params.id, user.id, transaction);
        assertPending(offer);
        await offer.update({ status: "declined", respondedAt: new Date() }, { transaction });
        await audit(
          { user, university, meta },
          { action: "offer.declined", entityType: "offer", entityId: offer.id, changes: { status: ["pending", "declined"] } },
          transaction,
        );
      });
      return { data: toOffer(await load(university.id, params.id)) };
    },
    {
      member: STUDENT,
      params: IdParams,
      response: dataOf(OfferSchema),
      detail: {
        summary: "Decline an offer",
        description: "Frees the bed. The application stays approved, so the housing office can offer another room. 409 OFFER_EXPIRED or OFFER_NOT_PENDING.",
      },
    },
  );
