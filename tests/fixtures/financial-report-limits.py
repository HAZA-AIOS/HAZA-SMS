import json
import pathlib
import re
import sqlite3
import sys

root = pathlib.Path(__file__).resolve().parents[2]
db = sqlite3.connect(":memory:")
for migration in sorted((root / "drizzle").glob("[0-9][0-9][0-9][0-9]_*.sql")):
    db.executescript(migration.read_text())
# Existing finance routes add these compatibility fields to migrated databases.
db.executescript("""
    CREATE TABLE IF NOT EXISTS finance_opening_income(organization_id,campus_id,cutoff_date,starting_balance_equity,retained_earnings);
    CREATE TABLE IF NOT EXISTS finance_cash_cutoff(organization_id,campus_id,account_id,amount,cutoff_date);
""")
for table, column in [
    ("staff_advance_recoveries", "financial_account_id TEXT"),
    ("payroll_payments", "financial_account_id TEXT"),
    ("student_historical_ledger_entries", "deleted_at INTEGER"),
]:
    if column.split()[0] not in {row[1] for row in db.execute(f"PRAGMA table_info({table})")}:
        db.execute(f"ALTER TABLE {table} ADD COLUMN {column}")

# Production rejects long UNION chains that desktop SQLite accepts by default.
db.setlimit(sqlite3.SQLITE_LIMIT_COMPOUND_SELECT, 5)
for report in json.load(sys.stdin):
    query = report["sql"]
    count = max(map(int, re.findall(r"\?(\d+)", query)))
    try:
        db.execute("SELECT * FROM (" + query + ") LIMIT 101",
                   ["org", "campus", "2026-01-01", "2026-12-31"][:count]).fetchall()
    except sqlite3.Error as error:
        raise AssertionError(report["key"]) from error
