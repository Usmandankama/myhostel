export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly fields: Record<string, string> = {},
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export const badRequest = (code: string, message: string, fields: Record<string, string> = {}) =>
  new ApiError(400, code, message, fields);

export const unauthorized = (message = "Please sign in again.", code = "UNAUTHORIZED") =>
  new ApiError(401, code, message);

export const forbidden = (message = "You don't have access to this.", code = "FORBIDDEN") =>
  new ApiError(403, code, message);

export const notFound = (what = "This item") => new ApiError(404, "NOT_FOUND", `${what} was not found.`);

/** A business rule blocked the action; `code` says which. */
export const conflict = (code: string, message: string) => new ApiError(409, code, message);