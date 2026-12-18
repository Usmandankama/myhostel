import { Elysia, t } from "elysia";
import { Op, type Transaction } from "sequelize";
import { sequelize } from "../../db/sequelize";
import { audit, diff } from "../../lib/audit";
import { badRequest, conflict, notFound } from "../../lib/errors";
import { DateOnly, IdParams, Sen, dataOf, errorResponses, isRealDate } from "../../lib/http";
import { claimUpload } from "../../lib/uploads";
import { ADMIN, auth } from "../../middleware/auth";
import { requestMeta } from "../../middleware/request-meta";
import { HeadLease, Property } from "../../models";
import { findProperty } from "./access";
import { HeadLeaseSchema, toHeadLease } from "./schemas";

const editable = {
  landlordName: t.String({ minLength: 1, maxLength: 150 }),
  landlordContact: t.String({ maxLength: 300 }),
  startDate: DateOnly,
  /** No booking may end after this. */
  endDate: DateOnly,
  monthlyRentSen: Sen,
  /** `key` from POST /v1/uploads with purpose `lease_document`; null removes the document. */
  documentKey: t.Nullable(t.String({ maxLength: 300 })),
};

function checkDates(startDate: string, endDate: string) {
  const fields: Record<string, string> = {};
  if (!isRealDate(startDate)) fields.startDate = "Enter a real date.";
  if (!isRealDate(endDate)) fields.endDate = "Enter a real date.";
  else if (startDate >= endDate) fields.endDate = "The lease must end after it starts.";
  if (Object.keys(fields).length) throw badRequest("VALIDATION_FAILED", "Check the highlighted fields.", fields);
}

/** Leases of one property may not overlap: each day has at most one landlord. */
async function assertNoOverlap(propertyId: string, startDate: string, endDate: string, exceptId: string | null, transaction: Transaction) {
  const clash = await HeadLease.findOne({
    where: {
      propertyId,
      startDate: { [Op.lt]: endDate },
      endDate: { [Op.gt]: startDate },
      ...(exceptId && { id: { [Op.ne]: exceptId } }),
    },
    transaction,
  });
  if (clash) {
    throw conflict("LEASE_OVERLAP", `These dates overlap the lease from ${clash.startDate} to ${clash.endDate}.`);
  }
}

/** Serialises lease writes per property, so two overlapping leases can't slip in together. */
const lockProperty = (id: string, transaction: Transaction) =>
  Property.findByPk(id, { attributes: ["id"], lock: transaction.LOCK.UPDATE, transaction });

export const headLeaseRoutes = new Elysia({ tags: ["Head leases"] })
  .use(requestMeta)
  .use(auth)
  .guard({ response: errorResponses })

  .get(
    "/properties/:id/head-leases",
    async ({ university, params }) => {
      const property = await findProperty(university.id, params.id);
      const leases = await HeadLease.findAll({ where: { propertyId: property.id }, order: [["startDate", "DESC"]] });
      return { data: leases.map(toHeadLease) };
    },
    {
      member: ADMIN,
      params: IdParams,
      response: dataOf(t.Array(HeadLeaseSchema)),
      detail: { summary: "A property's head leases, newest first" },
    },
  )

  .post(
    "/properties/:id/head-leases",
    async ({ user, university, meta, params, body, set }) => {
      checkDates(body.startDate, body.endDate);
      const lease = await sequelize.transaction(async (transaction) => {
        const property = await findProperty(university.id, params.id, undefined, transaction);
        if (property.ownershipType !== "leased") {
          throw conflict("PROPERTY_NOT_LEASED", "Only leased properties have head leases. Change the property's ownership first.");
        }
        await lockProperty(property.id, transaction);
        await assertNoOverlap(property.id, body.startDate, body.endDate, null, transaction);
        if (body.documentKey) {
          await claimUpload(body.documentKey, { universityId: university.id, purpose: "lease_document", field: "documentKey" }, transaction);
        }
        const lease = await HeadLease.create(
          {
            universityId: university.id,
            propertyId: property.id,
            landlordName: body.landlordName.trim(),
            landlordContact: body.landlordContact?.trim() ?? "",
            startDate: body.startDate,
            endDate: body.endDate,
            monthlyRentSen: body.monthlyRentSen,
            documentKey: body.documentKey ?? null,
          },
          { transaction },
        );
        await audit(
          { user, university, meta },
          {
            action: "head_lease.created",
            entityType: "head_lease",
            entityId: lease.id,
            changes: { propertyId: property.id, startDate: lease.startDate, endDate: lease.endDate, monthlyRentSen: lease.monthlyRentSen },
          },
          transaction,
        );
        return lease;
      });
      set.status = 201;
      return { data: toHeadLease(lease) };
    },
    {
      member: ADMIN,
      params: IdParams,
      body: t.Object({
        landlordName: editable.landlordName,
        landlordContact: t.Optional(editable.landlordContact),
        startDate: editable.startDate,
        endDate: editable.endDate,
        monthlyRentSen: editable.monthlyRentSen,
        documentKey: t.Optional(editable.documentKey),
      }),
      response: { 201: dataOf(HeadLeaseSchema) },
      detail: {
        summary: "Record a head lease for a leased property",
        description: "409 PROPERTY_NOT_LEASED for owned properties; 409 LEASE_OVERLAP if the dates overlap another lease.",
      },
    },
  )

  .patch(
    "/head-leases/:id",
    async ({ user, university, meta, params, body }) => {
      const lease = await sequelize.transaction(async (transaction) => {
        const lease = await HeadLease.findOne({ where: { id: params.id, universityId: university.id }, transaction });
        if (!lease) throw notFound("This head lease");

        const values: Partial<HeadLease> = {};
        if (body.landlordName !== undefined) values.landlordName = body.landlordName.trim();
        if (body.landlordContact !== undefined) values.landlordContact = body.landlordContact.trim();
        if (body.startDate !== undefined) values.startDate = body.startDate;
        if (body.endDate !== undefined) values.endDate = body.endDate;
        if (body.monthlyRentSen !== undefined) values.monthlyRentSen = body.monthlyRentSen;
        if (body.documentKey !== undefined) values.documentKey = body.documentKey;

        const changes = diff(lease.get(), values);
        if (!Object.keys(changes).length) return lease;

        if (changes.startDate || changes.endDate) {
          const startDate = values.startDate ?? lease.startDate;
          const endDate = values.endDate ?? lease.endDate;
          checkDates(startDate, endDate);
          await lockProperty(lease.propertyId, transaction);
          await assertNoOverlap(lease.propertyId, startDate, endDate, lease.id, transaction);
        }
        if (changes.documentKey && values.documentKey) {
          await claimUpload(values.documentKey, { universityId: university.id, purpose: "lease_document", field: "documentKey" }, transaction);
        }
        await lease.update(values, { transaction });
        await audit(
          { user, university, meta },
          { action: "head_lease.updated", entityType: "head_lease", entityId: lease.id, changes },
          transaction,
        );
        return lease;
      });
      return { data: toHeadLease(lease) };
    },
    {
      member: ADMIN,
      params: IdParams,
      body: t.Partial(t.Object(editable)),
      response: dataOf(HeadLeaseSchema),
      detail: {
        summary: "Edit a head lease",
        description: "Send only the fields to change. 409 LEASE_OVERLAP if new dates overlap another lease.",
      },
    },
  );
