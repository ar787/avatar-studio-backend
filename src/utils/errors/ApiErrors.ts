import { HttpStatusCode } from '@/utils/httpStatusCodes.js';
import { BaseError } from './BaseError.js';

export class NotFoundError extends BaseError {
  constructor(message: string) {
    super('NotFoundError', HttpStatusCode.NOT_FOUND, true, message);
  }
}

export class ForbiddenError extends BaseError {
  constructor(message: string) {
    super('ForbiddenError', HttpStatusCode.FORBIDDEN, true, message);
  }
}

export class BadRequestError extends BaseError {
  constructor(message: string) {
    super('BadRequestError', HttpStatusCode.BAD_REQUEST, true, message);
  }
}

export class UnauthorizedError extends BaseError {
  constructor(message: string = 'Unauthorized access') {
    super('UnauthorizedError', HttpStatusCode.UNAUTHORIZED, true, message);
  }
}

export class FileTooLargeError extends BaseError {
  constructor(message: string = 'File is to large') {
    super('FileTooLargeError', HttpStatusCode.CONTENT_TO_LARGE, true, message);
  }
}

/** The prompt or the generated image was refused by the content rules. */
export class ContentPolicyError extends BaseError {
  constructor(message: string) {
    super(
      'ContentPolicyError',
      HttpStatusCode.UNPROCESSABLE_ENTITY,
      true,
      message,
    );
  }
}

export class TooManyRequestsError extends BaseError {
  constructor(message: string) {
    super(
      'TooManyRequestsError',
      HttpStatusCode.TOO_MANY_REQUESTS,
      true,
      message,
    );
  }
}

/** An upstream service (such as the image provider) failed or timed out. */
export class ServiceUnavailableError extends BaseError {
  constructor(message: string = 'Service temporarily unavailable') {
    super(
      'ServiceUnavailableError',
      HttpStatusCode.SERVICE_UNAVAILABLE,
      true,
      message,
    );
  }
}

export class InternalServerError extends BaseError {
  constructor(message: string = 'Internal Server Error') {
    super(
      'InternalServerError',
      HttpStatusCode.INTERNAL_SERVER_ERROR,
      false,
      message,
    );
  }
}
