# OutcomeGraph

OutcomeGraph tracks how well students attain learning outcomes. Instructors describe a course as a
weighted graph, assessments feed course learning outcomes, and those feed program outcomes. Uploading
a grade sheet then shows attainment at every level, for one student or for the whole class.

![A course graph with assessment scores flowing into learning outcomes and program outcomes](docs/course-graph.png)

## Features

- **Graph editor.** Build the three-layer graph in the browser (assessments, course outcomes, program
  outcomes) and weight each connection from 1 to 5.
- **Grade import.** Upload a CSV or Excel grade sheet. Columns are matched to assessments by name, with
  a mapping step for the ones that do not match. The importer understands Turkish university exports.
- **Attainment scores.** Class averages or any single student, with a coverage figure that shows how much
  of an outcome's weight is backed by actual grades.
- **Filtering and analysis.** Filter students by any assessment, outcome or score threshold and inspect
  the matching cohort.
- **Syllabus import.** Extract assessments and outcomes from a syllabus PDF with an LLM, review the
  suggestion, then apply it. Optional; it needs an API key.
- **PDF report cards.** Per student, per course and per program.
- **Roles.** Department heads manage the program outcomes, courses and lecturers. Lecturers see and edit
  only their own courses.

## How scoring works

Every node holds a score between 0 and 100. An assessment's score is the grade. An outcome's score is
the weighted mean of the scored nodes feeding it, using the edge weights; inputs without a score are
skipped instead of counted as zero. The coverage of an outcome is the share of its incoming weight
that comes from scored inputs, so a score built from one of five assessments is visibly thin.

For a class view, assessment nodes hold the class average. For a student view, they hold that
student's grades and the same formula runs on top.

## Quick start

### Docker

```bash
SECRET_KEY=$(openssl rand -hex 32) docker compose up --build
```

Open <http://localhost:3000>. The stack starts empty. Load the demo course, which also creates a
department head (`head`) and a lecturer (`lecturer`) with the password you choose:

```bash
docker compose exec backend python manage.py seed_demo --password 'choose-a-password'
```

### Local development

Needs Python 3.12 or newer and Node.js 22 or newer.

```bash
./run_dev.sh
```

The script creates a virtual environment, installs dependencies, migrates the database, asks for a
department head account on the first run, and starts both servers. The backend runs on
<http://127.0.0.1:8000> and the frontend on <http://localhost:3000>. To load the demo course:

```bash
cd backend
DEBUG=true python manage.py seed_demo --password 'choose-a-password'
```

## Configuration

Backend settings come from environment variables. Defaults are safe: debug is off and a secret key
is required.

| Variable                                    | Default                                       | Purpose                                                |
| ------------------------------------------- | --------------------------------------------- | ------------------------------------------------------ |
| `SECRET_KEY`                                | required unless `DEBUG=true`                  | Django secret key                                      |
| `DEBUG`                                     | `false`                                       | Local development mode                                 |
| `ALLOWED_HOSTS`                             | `localhost,127.0.0.1,[::1]`                   | Accepted host names                                    |
| `CORS_ALLOWED_ORIGINS`                      | `http://localhost:3000,...`                   | Frontend origins                                       |
| `FRONTEND_URL`                              | `http://localhost:3000`                       | Base URL of reset-password links                       |
| `APP_NAME`                                  | `OutcomeGraph`                                | Name used in emails                                    |
| `DATABASE_PATH`                             | `backend/db.sqlite3`                          | SQLite file                                            |
| `ENABLE_ADMIN`                              | `false`                                       | Expose the Django admin outside debug mode             |
| `LOGIN_THROTTLE_RATE`                       | `10/min`                                      | Login attempts per address and per username            |
| `MAX_UPLOAD_MB`, `MAX_UPLOAD_ROWS`          | `10`, `20000`                                 | Upload limits                                          |
| `SECURE_COOKIES`, `HSTS_SECONDS`            | `true`, `0`                                   | HTTPS hardening outside debug mode                     |
| `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_USE_TLS` | unset, `587`, `true`                          | SMTP server; reset links print to the console if unset |
| `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD`    | unset                                         | SMTP credentials                                       |
| `DEFAULT_FROM_EMAIL`                        | `noreply@localhost`                           | Sender address                                         |
| `LLM_API_KEY`, `LLM_API_URL`, `LLM_MODEL`   | unset, Google AI Studio, `gemma-4-26b-a4b-it` | Syllabus import (OpenAI-compatible API)                |

The frontend reads `NEXT_PUBLIC_API_URL` (backend origin, default `http://127.0.0.1:8000`) and
`NEXT_PUBLIC_APP_NAME` at build time.

## Development

```bash
# Backend (from backend/)
pip install -r requirements-dev.txt
python manage.py test
ruff check . && ruff format --check .

# Frontend (from frontend/)
npm ci
npm test
npm run lint && npm run format:check
npm run build

# Security scan (from the repository root)
semgrep scan --config auto
```

CI runs the same checks on every push; see `.github/workflows/`.

## Project layout

```text
backend/
  outcomegraph/   graph models, scoring, syllabus import, report cards
  outcomes/       grade-sheet upload and stored student grades
  programs/       courses and course-level access rules
  users/          accounts, roles, password reset, login throttling
frontend/app/     Next.js pages and the React Flow graph editor
examples/         a sample grade sheet
```

## Limitations

- SQLite is the only supported database.
- API tokens live in `localStorage` and do not expire until logout; see [SECURITY.md](SECURITY.md).
- The grade importer targets the column layout of Turkish university exports and generic CSV files.

## Contributors

OutcomeGraph started as a team course project. Thanks to
[@cosmicproc](https://github.com/cosmicproc), [@alptuu](https://github.com/alptuu),
[@denizozgur](https://github.com/denizozgur) and [@onoje](https://github.com/onoje).

## License

[MIT](LICENSE)
