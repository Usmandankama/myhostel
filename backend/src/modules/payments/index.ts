import { Elysia } from "elysia";
import { invoiceRoutes, paymentRoutes } from "./invoices.routes";

/** Invoices and payments routes under /v1 (milestone 4). */
export const paymentsV1 = new Elysia().use(invoiceRoutes).use(paymentRoutes);
