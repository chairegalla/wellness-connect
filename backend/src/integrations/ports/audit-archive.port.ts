/**
 * The write-once copy of the audit log, which nobody can change or delete for 3 years, not even an
 * administrator. The backend can only add to it. Reading it needs a role of its own.
 */
export abstract class AuditArchive {
  /** Saves a file. Does nothing if there already is one with this key: its content is the same. */
  abstract add(key: string, data: string): Promise<void>;
}
