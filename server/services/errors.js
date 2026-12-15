// Service errors carry an HTTP status and a plain-language message the page shows as written.
export class AppError extends Error {
  constructor(status, code, message, field) {
    super(message);
    Object.assign(this, { status, code, field });
  }
}

export const badRequest = (message, field) => new AppError(400, 'validation', message, field);
export const unauthorized = (message) => new AppError(401, 'unauthorized', message);
export const forbidden = (message) => new AppError(403, 'forbidden', message);
export const notFound = (message) => new AppError(404, 'not_found', message);
export const conflict = (message) => new AppError(409, 'conflict', message);
