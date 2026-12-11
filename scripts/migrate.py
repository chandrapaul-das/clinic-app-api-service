import asyncio
import os
import sys
import asyncpg
from dotenv import load_dotenv

load_dotenv()

# Add root directory to sys.path
sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from app.core.database import resolve_hostname

async def run_migration():
    db_url = os.getenv("DATABASE_URL")
    if not db_url:
        print("DATABASE_URL is missing.")
        return

    import urllib.parse
    parsed = urllib.parse.urlparse(db_url)
    hostname = parsed.hostname
    ip = resolve_hostname(hostname) if hostname else hostname

    print(f"Connecting to Neon PostgreSQL at {hostname} ({ip})...")

    conn = await asyncpg.connect(
        user=parsed.username,
        password=parsed.password,
        host=ip,
        port=parsed.port or 5432,
        database=parsed.path.lstrip('/'),
        ssl="require"
    )

    try:
        script_dir = os.path.dirname(os.path.abspath(__file__))
        schema_path = os.path.join(script_dir, "schema.sql")

        with open(schema_path, "r", encoding="utf-8") as f:
            sql = f.read()

        print("Executing schema migration...")
        await conn.execute(sql)
        print("Schema migration completed successfully!")

        tables = await conn.fetch("""
            SELECT table_name
            FROM information_schema.tables
            WHERE table_schema = 'public'
            ORDER BY table_name;
        """)

        print("Database tables in Neon DB:")
        for t in tables:
            print(f" - {t['table_name']}")

    finally:
        await conn.close()

if __name__ == "__main__":
    asyncio.run(run_migration())
