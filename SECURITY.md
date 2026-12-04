# Security policy

## Reporting a vulnerability

Please report security problems privately through GitHub's
["Report a vulnerability"](../../security/advisories/new) form on this repository
instead of opening a public issue. Include the steps to reproduce and the affected
version. Reports are acknowledged within a week.

## Deployment checklist

- Set `SECRET_KEY` to a long random value. The server refuses to start without it
  unless `DEBUG=true`.
- Keep `DEBUG` off in production and list your hostnames in `ALLOWED_HOSTS`.
- Set `CORS_ALLOWED_ORIGINS` and `FRONTEND_URL` to your frontend's origin.
- Serve the app over HTTPS. Secure cookies are on by default when `DEBUG` is off;
  set `HSTS_SECONDS` once HTTPS works.
- Configure SMTP (`EMAIL_HOST`, `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD`) through
  environment variables; never commit credentials.
- The Django admin is disabled unless `DEBUG` or `ENABLE_ADMIN=true`.

## Access model

Department heads and admins reach every course. Lecturers reach only the courses
assigned to them: graph editing, grade uploads and report cards are all checked
against course ownership. Only department heads can create or change program
outcomes and user roles.

## Known limitations

- The API token is kept in the browser's `localStorage` and does not expire until
  the user logs out.
- Login attempts are throttled per address and per username with an in-process
  cache; use a shared cache (for example Redis) when running several workers.
- SQLite is the only supported database.
