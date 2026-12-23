// Runs before the tests: points the API at a separate test database, then rebuilds it
// from the migrations and demo seed. Set TEST_DATABASE_URL to choose the database;
// by default it's DATABASE_URL with "_test" added to the database name.
import { afterAll } from "bun:test";
import { rm } from "node:fs/promises";
import { Client } from "pg";

process.env.NODE_ENV = "test";
// Files go to a throwaway folder on disk, never to a real bucket
process.env.S3_BUCKET = "";
process.env.PUBLIC_API_URL = "http://localhost";
// Tests stand in for the map service; one that forgets to must fail, not reach the real one
process.env.OVERPASS_URL = "http://overpass.invalid/";
const base = process.env.DATABASE_URL;
if (!base && !process.env.TEST_DATABASE_URL) throw new Error("Set DATABASE_URL or TEST_DATABASE_URL to run the tests.");

const url = new URL(process.env.TEST_DATABASE_URL ?? base!);
if (!process.env.TEST_DATABASE_URL) url.pathname = `${url.pathname.replace(/^\//, "")}_test`;
const dbName = url.pathname.replace(/^\//, "");
if (!dbName.endsWith("_test")) throw new Error(`Refusing to reset "${dbName}": test databases must end in _test.`);
process.env.DATABASE_URL = url.toString();
// Named after the database, so runs against different databases don't delete each other's files
process.env.STORAGE_DIR = `${import.meta.dir}/../.storage/${dbName}`;

// Create the test database if it doesn't exist yet
const admin = new Client({ connectionString: Object.assign(new URL(url), { pathname: "/postgres" }).toString() });
await admin.connect();
const { rowCount } = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
if (!rowCount) await admin.query(`CREATE DATABASE "${dbName.replace(/"/g, '""')}"`);
await admin.end();

const { sequelize } = await import("../src/db/sequelize");
const { migrator, seeder } = await import("../src/db/migrator");
await sequelize.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
await rm(process.env.STORAGE_DIR, { recursive: true, force: true });
const quiet = { info() {}, warn() {}, error: console.error, debug() {} };
migrator.options.logger = quiet;
seeder.options.logger = quiet;
await migrator.up();
await seeder.up();

// Every test file shares this connection; close it once, after the last one
afterAll(() => sequelize.close());
