/**
 * Application errors. Services throw these; the HTTP layer (src/server/http/route.ts)
 * is the only place that maps them to status codes and the error envelope:
 *
 *   { "error": { "code": "NOT_FOUND", "message": "Order not found", "details": … } }
 */
export type ErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "INVALID_CREDENTIALS"
  | "FORBIDDEN"
  | "CSRF_REJECTED"
  | "NOT_FOUND"
  | "IDEMPOTENCY_KEY_REUSED"
  | "INVALID_TRANSITION"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "INTERNAL_ERROR";

export abstract class AppError extends Error {
  abstract readonly status: number;
  abstract readonly code: ErrorCode;

  constructor(
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class ValidationError extends AppError {
  readonly status = 400;
  readonly code = "VALIDATION_ERROR";
}

export class UnauthorizedError extends AppError {
  readonly status = 401;
  readonly code = "UNAUTHORIZED";
  constructor(message = "Authentication required") {
    super(message);
  }
}

/** Same message whether the email or the password was wrong, so accounts can't be enumerated. */
export class InvalidCredentialsError extends AppError {
  readonly status = 401;
  readonly code = "INVALID_CREDENTIALS";
  constructor() {
    super("Invalid email or password");
  }
}

export class ForbiddenError extends AppError {
  readonly status = 403;
  readonly code = "FORBIDDEN";
  constructor(message = "You do not have permission to perform this action") {
    super(message);
  }
}

export class CsrfError extends AppError {
  readonly status = 403;
  readonly code = "CSRF_REJECTED";
  constructor() {
    super("Cross-site request rejected");
  }
}

/** Also used when a customer asks for someone else's order: 404, never 403, so ids can't be probed. */
export class NotFoundError extends AppError {
  readonly status = 404;
  readonly code = "NOT_FOUND";
}

export class IdempotencyKeyReusedError extends AppError {
  readonly status = 409;
  readonly code = "IDEMPOTENCY_KEY_REUSED";
  constructor() {
    super("This Idempotency-Key was already used with a different request body");
  }
}

export class InvalidTransitionError extends AppError {
  readonly status = 409;
  readonly code = "INVALID_TRANSITION";
  constructor(
    readonly from: string,
    readonly to: string,
  ) {
    super(`Cannot change order status from ${from} to ${to}`, { from, to });
  }
}

/** The order changed between read and write (compare-and-set lost); safe to re-read and retry. */
export class ConcurrentModificationError extends AppError {
  readonly status = 409;
  readonly code = "CONFLICT";
  constructor(message = "The order was modified concurrently; reload and try again") {
    super(message);
  }
}

export class RateLimitedError extends AppError {
  readonly status = 429;
  readonly code = "RATE_LIMITED";
  constructor(readonly retryAfterSeconds: number) {
    super("Too many attempts. Try again later.", { retryAfterSeconds });
  }
}
