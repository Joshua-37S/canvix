# Lessons

- Test generated SQLite migrations on an empty database. Prisma 6.19.3
  emitted bare JSON literals in the SQLite baseline. Quoting them as SQL
  string defaults allowed the migration and seed to run.
- Resolve the database path before loading Next's standalone server. It
  changes the process directory, and Prisma's CLI and libSQL use different
  bases for relative paths.
- Check SQLite's BLOB concatenation and numbered parameter binding with the
  actual native driver. Concatenation without a BLOB cast returns text.
- SQLite generates sequence IDs only for `INTEGER PRIMARY KEY`. Prisma's
  `BigInt @id @default(autoincrement())` emitted `BIGINT PRIMARY KEY`.
  Editor acceptance caught the failed event and activity writes.
- An HTTP 503 is an unacknowledged write. Keep queued operations for retry
  and keep in-flight operations in the IndexedDB snapshot until acknowledgement.
- A standalone process can start without a working storage driver. Deno
  passed process startup after CommonJS detection, then failed the SQLite
  health probe because libSQL resolved its web client.
- Treat embedded clipboard metadata as a candidate, not as a prerequisite
  for using visible HTML. Preserve unsupported-object warnings and test
  UTF-16 offsets with multi-unit characters.
- Test SQLite settings after a Prisma transaction. The libSQL client gives
  the transaction its current connection and opens a fresh connection for
  the next query.
- Exercise scheduled backups through launchd. The macOS SQLite CLI rejected
  a pre-created empty destination for `VACUUM INTO`; a new path inside a
  private staging directory worked. Restore the result to a separate file.
