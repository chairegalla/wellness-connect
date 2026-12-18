/** An ISO 8601 date and time with offset, for example `2027-01-05T10:30:00+05:30`. */
export type IsoDateTime = string;

/** An ISO 8601 calendar date, for example `1990-04-21`. */
export type IsoDate = string;

/** Money in paise (100 paise = 1 rupee), so amounts are always whole numbers. */
export type Paise = number;

/** A file returned by an external system, such as a report or receipt PDF. */
export interface DocumentFile {
  fileName: string;
  contentType: string;
  data: Uint8Array;
}

export type PortErrorCode =
  /** The record does not exist in the external system. */
  | 'NOT_FOUND'
  /** The request clashes with the external system's current state, for example a slot that was just taken. */
  | 'CONFLICT'
  /** The external system refused the request, for example a policy that failed verification. */
  | 'REJECTED'
  /** The external system could not be reached or timed out; the caller may retry. */
  | 'UNAVAILABLE';

/** The one error type that every adapter throws, so callers never depend on a vendor's own errors. */
export class PortError extends Error {
  constructor(
    readonly code: PortErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'PortError';
  }
}
