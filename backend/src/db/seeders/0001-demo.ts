import type { MigrationFn } from "umzug";
import type { QueryInterface } from "sequelize";
import { Announcement, Membership, StudentProfile, University, User } from "../../models";
import { hashPassword } from "../../lib/tokens";

// Demo data for local development. Every account's password is "password123".
// The accounts are listed in backend/README.md.

export const DEMO_PASSWORD = "password123";

export const up: MigrationFn<QueryInterface> = async () => {
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const verified = new Date();

  const demo = await University.create({
    slug: "demo",
    name: "Universiti Demo",
    timezone: "Asia/Kuala_Lumpur",
    primaryColour: "#1d4ed8",
  });
  const second = await University.create({
    slug: "kolej-contoh",
    name: "Kolej Contoh",
    timezone: "Asia/Kuala_Lumpur",
    primaryColour: "#047857",
  });

  const [admin, manager, student, unverified] = await User.bulkCreate([
    { email: "admin@demo.test", name: "Aisyah Admin", passwordHash, emailVerifiedAt: verified },
    { email: "manager@demo.test", name: "Mei Ling Manager", passwordHash, emailVerifiedAt: verified, phone: "+60123456789" },
    { email: "student@demo.test", name: "Siti Student", passwordHash, emailVerifiedAt: verified, phone: "+60198765432" },
    { email: "new.student@demo.test", name: "Nur Unverified", passwordHash },
  ]);

  await Membership.bulkCreate([
    { userId: admin!.id, universityId: demo.id, role: "uni_admin" },
    // Property ids are filled in once properties exist (milestone 2)
    { userId: manager!.id, universityId: demo.id, role: "property_manager", propertyIds: [] },
    // The manager is an admin at a second university, to try the university switcher
    { userId: manager!.id, universityId: second.id, role: "uni_admin" },
    { userId: student!.id, universityId: demo.id, role: "student" },
    { userId: unverified!.id, universityId: demo.id, role: "student" },
  ]);

  await StudentProfile.create({
    userId: student!.id,
    universityId: demo.id,
    matricNumber: "A21CS0001",
    programme: "Bachelor of Computer Science",
    gender: "female",
    emergencyContactName: "Rahim bin Ali",
    emergencyContactPhone: "+60123334444",
    emergencyContactRelationship: "Father",
  });

  await Announcement.create({
    universityId: demo.id,
    title: "Welcome to the new housing portal",
    body: "Applications for next semester open soon. Complete your student profile so the housing office can verify you.",
    authorId: admin!.id,
  });
};

export const down: MigrationFn<QueryInterface> = async () => {
  await User.destroy({ where: { email: ["admin@demo.test", "manager@demo.test", "student@demo.test", "new.student@demo.test"] } });
  await University.destroy({ where: { slug: ["demo", "kolej-contoh"] } });
};
