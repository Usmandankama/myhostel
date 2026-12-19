import type { MigrationFn } from "umzug";
import type { QueryInterface } from "sequelize";
import { Application, ApplicationWindow, Property, RoomType, University, User } from "../../models";

// Demo application windows for Universiti Demo: one open now, one draft for later,
// and a submitted application from the demo student so the review queue isn't empty.

const DAY = 24 * 60 * 60 * 1000;

export const up: MigrationFn<QueryInterface> = async () => {
  const demo = await University.findOne({ where: { slug: "demo" } });
  if (!demo) return;
  const universityId = demo.id;
  const now = Date.now();

  const open = await ApplicationWindow.create({
    universityId,
    name: "Semester 2 2026/27",
    // Relative to when the seed runs, so the demo always has a window taking applications
    opensAt: new Date(now - DAY),
    closesAt: new Date(now + 30 * DAY),
    tenancyStart: "2027-03-01",
    tenancyEnd: "2027-07-31",
    offerExpiryHours: 72,
    depositSen: 30_000,
    reservationFeeSen: 5_000,
    status: "open",
  });
  await ApplicationWindow.create({
    universityId,
    name: "Semester 1 2027/28",
    opensAt: new Date("2027-06-01T00:00:00+08:00"),
    closesAt: new Date("2027-07-15T23:59:59+08:00"),
    tenancyStart: "2027-09-01",
    tenancyEnd: "2028-01-31",
    offerExpiryHours: 72,
    depositSen: 30_000,
    reservationFeeSen: 5_000,
  });

  const student = await User.findOne({ where: { email: "student@demo.test" } });
  const cempaka = await Property.findOne({ where: { universityId, name: "Kolej Kediaman Cempaka" } });
  const single = await RoomType.findOne({ where: { universityId, name: "Single en-suite" } });
  const twin = await RoomType.findOne({ where: { universityId, name: "Twin shared" } });
  if (student && cempaka && single && twin) {
    await Application.create({
      universityId,
      windowId: open.id,
      studentId: student.id,
      status: "submitted",
      submittedAt: new Date(now - DAY / 2),
      preferences: [
        { propertyId: cempaka.id, roomTypeId: single.id },
        { propertyId: cempaka.id, roomTypeId: twin.id },
      ],
    });
  }
};

export const down: MigrationFn<QueryInterface> = async () => {
  const demo = await University.findOne({ where: { slug: "demo" } });
  if (!demo) return;
  // Applications go with their window
  await ApplicationWindow.destroy({ where: { universityId: demo.id, name: ["Semester 2 2026/27", "Semester 1 2027/28"] } });
};
