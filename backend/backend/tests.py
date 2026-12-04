import os
import subprocess
import sys
from pathlib import Path

from django.test import SimpleTestCase

BACKEND_DIR = Path(__file__).resolve().parent.parent


def run_check(**env):
    clean = {k: v for k, v in os.environ.items() if k not in ("DEBUG", "SECRET_KEY")}
    return subprocess.run(
        [sys.executable, "manage.py", "check"],
        cwd=BACKEND_DIR,
        env={**clean, **env},
        capture_output=True,
        text=True,
    )


class SettingsSafetyTests(SimpleTestCase):
    def test_refuses_to_start_without_secret_key_when_debug_is_off(self):
        result = run_check()

        self.assertNotEqual(result.returncode, 0)
        self.assertIn("SECRET_KEY", result.stderr)

    def test_starts_with_an_explicit_secret_key(self):
        result = run_check(SECRET_KEY="a-long-random-value-for-this-test")

        self.assertEqual(result.returncode, 0, result.stderr)

    def test_debug_mode_allows_local_development_without_a_key(self):
        result = run_check(DEBUG="true")

        self.assertEqual(result.returncode, 0, result.stderr)
