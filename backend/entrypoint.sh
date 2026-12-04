#!/usr/bin/env bash
set -euo pipefail

python manage.py migrate --no-input
exec gunicorn backend.wsgi:application --bind 0.0.0.0:8000 --workers "${WEB_CONCURRENCY:-2}"
