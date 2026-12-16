import pg from "pg";
import { Sequelize } from "sequelize";
import { env } from "../config/env";

export const sequelize = new Sequelize(env.databaseUrl, {
  dialect: "postgres",
  dialectModule: pg,
  logging: env.dbLogging ? (sql) => console.debug(sql) : false,
  define: {
    // camelCase attributes in code, snake_case columns in the database
    underscored: true,
    timestamps: true,
  },
  pool: { max: 10, min: 0, idle: 10_000 },
});
