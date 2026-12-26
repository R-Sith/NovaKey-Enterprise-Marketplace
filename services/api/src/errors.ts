/**
 * Structured API errors and safe response serialization.
 * Internal stack traces, SQL errors, and secrets are never leaked to clients.
 */

export type ErrorCode =
  | 'BAD_REQUEST'
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'MFA_REQUIRED'
  | 'STEP_UP_REQUIRED'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'DELIVERY_CONFLICT'
  | 'RATE_LIMITED'
  | 'INSUFFICIENT_STOCK'
  | 'INTERNAL_ERROR';

export class AppError extends Error {
  public readonly status: number;
  public readonly code: ErrorCode;
  public readonly details?: Record<string, unknown>;

  constructor(
    status: number,
    code: ErrorCode,
    message: string,
    details?: Record<string, unknown>,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function badRequest(message: string, details?: Record<string, unknown>): AppError {
  return new AppError(400, 'BAD_REQUEST', message, details);
}

export function validationError(message: string, fields: Record<string, string>): AppError {
  return new AppError(400, 'VALIDATION_ERROR', message, { fields });
}

export function unauthorized(message = 'Authentication required'): AppError {
  return new AppError(401, 'UNAUTHORIZED', message);
}

export function forbidden(message = 'Insufficient permissions'): AppError {
  return new AppError(403, 'FORBIDDEN', message);
}

export function notFound(message = 'Resource not found'): AppError {
  return new AppError(404, 'NOT_FOUND', message);
}

export function conflict(message: string, details?: Record<string, unknown>): AppError {
  return new AppError(409, 'CONFLICT', message, details);
}

export function rateLimited(retryAfterSeconds: number): AppError {
  return new AppError(429, 'RATE_LIMITED', 'Too many requests. Please slow down.', {
    retryAfterSeconds,
  });
}

export function serializeErrorResponse(
  error: unknown,
  requestId: string,
  headers: Headers,
): Response {
  const responseHeaders = new Headers(headers);
  responseHeaders.set('Content-Type', 'application/json; charset=utf-8');
  responseHeaders.set('X-Request-Id', requestId);

  if (error instanceof AppError) {
    if (error.status === 429 && typeof error.details?.retryAfterSeconds === 'number') {
      responseHeaders.set('Retry-After', String(error.details.retryAfterSeconds));
    }
    return new Response(
      JSON.stringify({
        error: {
          code: error.code,
          message: error.message,
          ...(error.details ? { details: error.details } : {}),
          requestId,
        },
      }),
      { status: error.status, headers: responseHeaders },
    );
  }

  console.error(`[API][${requestId}] Unhandled error:`, error);

  return new Response(
    JSON.stringify({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected error occurred.',
        requestId,
      },
    }),
    { status: 500, headers: responseHeaders },
  );
}
