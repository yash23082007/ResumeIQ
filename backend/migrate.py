"""Run Alembic migrations safely against fresh, versioned, or legacy databases.

Legacy databases created before Alembic have the application tables but no
`alembic_version` table, so `alembic upgrade head` fails on the first
`create_table`. When that shape is detected we stamp the baseline revision
(0001) — matching the manual upgrade path in README — then upgrade to head.
Empty databases migrate normally; already-versioned databases upgrade normally.
"""

import subprocess
import sys

from sqlalchemy import inspect

from app.database import engine


def _tables():
    with engine.connect() as conn:
        return set(inspect(conn).get_table_names())


def main() -> None:
    tables = _tables()
    if tables and "alembic_version" not in tables and {"users", "resumes"} <= tables:
        print("Legacy unversioned schema detected — stamping baseline 0001")
        subprocess.run([sys.executable, "-m", "alembic", "stamp", "0001"], check=True)
    subprocess.run([sys.executable, "-m", "alembic", "upgrade", "head"], check=True)


if __name__ == "__main__":
    main()
