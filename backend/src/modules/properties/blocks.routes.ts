import { Elysia, t } from "elysia";
import { sequelize } from "../../db/sequelize";
import { audit, diff } from "../../lib/audit";
import { notFound } from "../../lib/errors";
import { IdParams, dataOf, errorResponses } from "../../lib/http";
import { ADMIN, auth } from "../../middleware/auth";
import { requestMeta } from "../../middleware/request-meta";
import { Block } from "../../models";
import { findProperty, roomCounts, uniqueField } from "./access";
import { BlockSchema, GenderRestrictionSchema, toBlock } from "./schemas";

const NAME_TAKEN = "Another block in this property already has this name.";
const Name = t.String({ minLength: 1, maxLength: 100 });

export const blockRoutes = new Elysia({ tags: ["Properties"] })
  .use(requestMeta)
  .use(auth)
  .guard({ response: errorResponses })

  .get(
    "/properties/:id/blocks",
    async ({ university, membership, params }) => {
      const property = await findProperty(university.id, params.id, membership);
      const blocks = await Block.findAll({ where: { propertyId: property.id }, order: [["name", "ASC"]] });
      const counts = await roomCounts("blockId", blocks.map((b) => b.id));
      return { data: blocks.map((b) => toBlock(b, counts.get(b.id) ?? 0)) };
    },
    {
      member: "any",
      params: IdParams,
      response: dataOf(t.Array(BlockSchema)),
      detail: { summary: "A property's blocks, by name" },
    },
  )

  .post(
    "/properties/:id/blocks",
    async ({ user, university, meta, params, body, set }) => {
      const block = await sequelize.transaction(async (transaction) => {
        const property = await findProperty(university.id, params.id, undefined, transaction);
        const block = await uniqueField("name", NAME_TAKEN, () =>
          Block.create(
            {
              universityId: university.id,
              propertyId: property.id,
              name: body.name.trim(),
              genderRestriction: body.genderRestriction ?? "mixed",
            },
            { transaction },
          ),
        );
        await audit(
          { user, university, meta },
          {
            action: "block.created",
            entityType: "block",
            entityId: block.id,
            changes: { propertyId: property.id, name: block.name, genderRestriction: block.genderRestriction },
          },
          transaction,
        );
        return block;
      });
      set.status = 201;
      return { data: toBlock(block) };
    },
    {
      member: ADMIN,
      params: IdParams,
      body: t.Object({
        name: Name,
        /** Who may be housed here. Defaults to `mixed`. */
        genderRestriction: t.Optional(GenderRestrictionSchema),
      }),
      response: { 201: dataOf(BlockSchema) },
      detail: { summary: "Add a block to a property" },
    },
  )

  .patch(
    "/blocks/:id",
    async ({ user, university, meta, params, body }) => {
      const block = await sequelize.transaction(async (transaction) => {
        const block = await Block.findOne({ where: { id: params.id, universityId: university.id }, transaction });
        if (!block) throw notFound("This block");
        const values: Partial<Block> = {};
        if (body.name !== undefined) values.name = body.name.trim();
        if (body.genderRestriction !== undefined) values.genderRestriction = body.genderRestriction;
        const changes = diff(block.get(), values, ["name", "genderRestriction"]);
        if (Object.keys(changes).length) {
          await uniqueField("name", NAME_TAKEN, () => block.update(values, { transaction }));
          await audit(
            { user, university, meta },
            { action: "block.updated", entityType: "block", entityId: block.id, changes },
            transaction,
          );
        }
        return block;
      });
      const counts = await roomCounts("blockId", [block.id]);
      return { data: toBlock(block, counts.get(block.id) ?? 0) };
    },
    {
      member: ADMIN,
      params: IdParams,
      body: t.Object({ name: t.Optional(Name), genderRestriction: t.Optional(GenderRestrictionSchema) }),
      response: dataOf(BlockSchema),
      detail: {
        summary: "Rename a block or change its gender restriction",
        description: "Existing bookings aren't moved when the restriction changes.",
      },
    },
  );
