export const REDACTED = '[redacted]';

/**
 * Field names whose values never reach a log, compared in lower case without punctuation, so
 * `date_of_birth` and `dateOfBirth` match the same entry. Names of whole records, such as
 * `patient` or `report`, are listed too: log their IDs instead.
 */
const SENSITIVE_KEYS = new Set([
  // Identity and contact details
  ...['mobile', 'mobilenumber', 'phone', 'phonenumber', 'email', 'address', 'deliveryaddress'],
  ...['fullname', 'firstname', 'lastname', 'patientname', 'displayname', 'holdername'],
  ...['dateofbirth', 'dob', 'holderdateofbirth', 'gender', 'sex'],
  ...['hispatientid', 'patientid', 'mrn', 'policynumber'],
  ...['emergencycontact', 'emergencycontactname', 'emergencycontactmobile'],
  // Health information
  ...['patient', 'patients', 'profile', 'profiles', 'report', 'reports', 'results', 'labresults'],
  ...['prescription', 'prescriptions', 'medication', 'medications', 'medicine', 'medicines'],
  ...['medicinename', 'dosage', 'visit', 'visits', 'diagnosis', 'symptoms', 'summary'],
  ...['bloodgroup', 'allergy', 'allergies', 'querymessage'],
  // Secrets
  ...['otp', 'pin', 'password', 'secret', 'apikey', 'signature', 'authorization', 'cookie'],
  ...['setcookie', 'token', 'tokenhash', 'accesstoken', 'refreshtoken', 'devicetoken'],
  ...['verificationtoken', 'xdoctorkey', 'doctorkey', 'browserurl'],
  // Unfiltered request and webhook contents
  ...['body', 'rawbody', 'payload', 'headers', 'query'],
]);

/** Sensitive values that can appear inside free text, such as an error message. */
const SENSITIVE_PATTERNS: RegExp[] = [
  /\bBearer\s+[^\s"',]+/gi,
  /\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, // JSON web tokens
  /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, // Email addresses
  /(?:\+|%2B)\d{10,15}(?!\d)/gi, // International phone numbers
  /(?<![\w-])(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?!\w)/g, // Indian mobile numbers
  /\bMRN-[\w-]+/gi, // Hospital patient IDs
];

function isSensitive(key: string, value: unknown): boolean {
  const name = key.toLowerCase().replace(/[^a-z0-9]/g, '');
  // `code` is usually a harmless error code, so it is hidden only when it looks like an OTP.
  if (name === 'code') return /^\d{4,8}$/.test(String(value));
  return SENSITIVE_KEYS.has(name);
}

export function redactText(text: string): string {
  return SENSITIVE_PATTERNS.reduce((result, pattern) => result.replace(pattern, REDACTED), text);
}

/** A copy of JSON-like data with sensitive fields and text removed at every depth. */
export function redact(value: unknown): unknown {
  if (typeof value === 'string') return redactText(value);
  if (Array.isArray(value)) return value.map(redact);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      isSensitive(key, item) ? REDACTED : redact(item),
    ]),
  );
}

/** Redacts one finished JSON log line. A line that cannot be checked is dropped, not written. */
export function redactLogLine(line: string): string {
  try {
    return `${JSON.stringify(redact(JSON.parse(line)))}\n`;
  } catch {
    return `${JSON.stringify({ level: 50, time: Date.now(), msg: 'Log line dropped: not JSON' })}\n`;
  }
}
