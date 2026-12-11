-- ADR 0217: an error the website records says what kind of error it was, the database's code when the database raised it,
-- and the first frame of the website's own code it came through. Still no message: a message can carry a child's name.
-- Vercel keeps its log one hour, so the digest alone left 257 errors a day (10 Dec) with no cause anyone could read.
alter table web_error
  add column if not exists name  text,   -- the error's class (Error, TypeError, PostgresError), at most 80 characters
  add column if not exists code  text,   -- a database error's SQLSTATE (57014 = cancelled by statement_timeout), else null
  add column if not exists frame text;   -- the first stack frame inside the website's code: file:line:column, no words
