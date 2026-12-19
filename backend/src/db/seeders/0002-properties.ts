import type { MigrationFn } from "umzug";
import type { CreationAttributes, QueryInterface } from "sequelize";
import { Block, HeadLease, Membership, Property, Room, RoomType, University, User } from "../../models";

// Demo properties and rooms for Universiti Demo. The demo property manager runs Kolej Kediaman Cempaka.

export const up: MigrationFn<QueryInterface> = async () => {
  const demo = await University.findOne({ where: { slug: "demo" } });
  if (!demo) return;
  const manager = await User.findOne({ where: { email: "manager@demo.test" } });
  const universityId = demo.id;

  const [single, twin, quad] = await RoomType.bulkCreate([
    {
      universityId,
      name: "Single en-suite",
      capacity: 1,
      basePriceSen: 65_000,
      billingPeriod: "month",
      amenities: ["Private bathroom", "Wi-Fi", "Desk"],
      description: "A single room with its own bathroom.",
    },
    {
      universityId,
      name: "Twin shared",
      capacity: 2,
      basePriceSen: 120_000,
      billingPeriod: "semester",
      amenities: ["Wi-Fi", "Shared bathroom"],
      description: "Two students share the room and a bathroom on the corridor.",
    },
    {
      universityId,
      name: "Quad shared",
      capacity: 4,
      basePriceSen: 90_000,
      billingPeriod: "semester",
      amenities: ["Wi-Fi", "Shared bathroom", "Lockers"],
      description: "Four students share the room.",
    },
  ]);

  const cempaka = await Property.create({
    universityId,
    managerId: manager?.id ?? null,
    name: "Kolej Kediaman Cempaka",
    campus: "Main campus",
    address: "Jalan Universiti 1, 81310 Skudai, Johor",
    lat: 1.559,
    lng: 103.637,
    ownershipType: "owned",
    amenities: ["Wi-Fi", "Laundry", "Cafeteria", "Surau", "24h security"],
    description: "The university's largest residential college, a short walk from the faculties.",
  });
  const residensi = await Property.create({
    universityId,
    name: "Residensi Taman Ilmu",
    campus: "City campus",
    address: "12 Jalan Ilmu, 54100 Kuala Lumpur",
    lat: 3.172,
    lng: 101.72,
    ownershipType: "leased",
    amenities: ["Wi-Fi", "Gym", "Study rooms"],
    description: "Apartments leased from a private landlord, next to the LRT station.",
  });
  await Property.create({
    universityId,
    name: "Kolej Lama",
    campus: "Main campus",
    address: "Jalan Universiti 9, 81310 Skudai, Johor",
    ownershipType: "owned",
    status: "inactive",
    description: "Closed for renovation.",
  });

  const [blockA, blockB, tower] = await Block.bulkCreate([
    { universityId, propertyId: cempaka.id, name: "Block A", genderRestriction: "female" },
    { universityId, propertyId: cempaka.id, name: "Block B", genderRestriction: "male" },
    { universityId, propertyId: residensi.id, name: "Tower 1", genderRestriction: "mixed" },
  ]);

  const rooms: CreationAttributes<Room>[] = [];
  for (const block of [blockA!, blockB!]) {
    for (let floor = 1; floor <= 2; floor++) {
      for (let n = 1; n <= 4; n++) {
        const roomType = n === 1 ? single! : twin!;
        rooms.push({ universityId, blockId: block.id, roomTypeId: roomType.id, floor, number: `${block.name.slice(-1)}-${floor}0${n}` });
      }
    }
  }
  for (let n = 1; n <= 6; n++) {
    rooms.push({
      universityId,
      blockId: tower!.id,
      roomTypeId: n <= 2 ? single!.id : quad!.id,
      floor: 3,
      number: `T1-30${n}`,
      // The corner rooms cost more
      priceOverrideSen: n === 1 ? 72_000 : null,
    });
  }
  rooms[0]!.status = "maintenance";
  await Room.bulkCreate(rooms);

  await HeadLease.create({
    universityId,
    propertyId: residensi.id,
    landlordName: "Ilmu Properties Sdn Bhd",
    landlordContact: "leasing@ilmu-properties.test · +60 3-1234 5678",
    startDate: "2026-01-01",
    endDate: "2028-12-31",
    monthlyRentSen: 4_500_000,
  });

  if (manager) {
    await Membership.update(
      { propertyIds: [cempaka.id] },
      { where: { userId: manager.id, universityId, role: "property_manager" } },
    );
  }
};

export const down: MigrationFn<QueryInterface> = async () => {
  const demo = await University.findOne({ where: { slug: "demo" } });
  if (!demo) return;
  await Membership.update({ propertyIds: [] }, { where: { universityId: demo.id, role: "property_manager" } });
  // Blocks, rooms and head leases go with their property
  await Room.destroy({ where: { universityId: demo.id } });
  await Property.destroy({ where: { universityId: demo.id } });
  await RoomType.destroy({ where: { universityId: demo.id } });
};
