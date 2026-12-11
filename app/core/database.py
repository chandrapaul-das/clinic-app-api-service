import socket
import urllib.parse
import asyncpg
from app.core.config import settings

def resolve_hostname(hostname: str) -> str:
    try:
        import dns.resolver
        resolver = dns.resolver.Resolver()
        resolver.nameservers = ['8.8.8.8', '1.1.1.1']
        answers = resolver.resolve(hostname, 'A')
        if answers:
            return str(answers[0])
    except Exception:
        pass
    try:
        return socket.gethostbyname(hostname)
    except Exception:
        return hostname

_pool = None

async def get_pool():
    global _pool
    if _pool is not None:
        return _pool

    raw_url = settings.DATABASE_URL
    parsed = urllib.parse.urlparse(raw_url)

    hostname = parsed.hostname
    ip = resolve_hostname(hostname) if hostname else hostname

    user = parsed.username
    password = parsed.password
    database = parsed.path.lstrip('/')
    port = parsed.port or 5432

    _pool = await asyncpg.create_pool(
        user=user,
        password=password,
        host=ip,
        port=port,
        database=database,
        ssl="require",
        min_size=1,
        max_size=10
    )
    return _pool

async def execute_query(query: str, *args):
    pool = await get_pool()
    async with pool.acquire() as conn:
        return await conn.fetch(query, *args)

async def execute_one(query: str, *args):
    pool = await get_pool()
    async with pool.acquire() as conn:
        return await conn.fetchrow(query, *args)

async def execute_statement(query: str, *args):
    pool = await get_pool()
    async with pool.acquire() as conn:
        return await conn.execute(query, *args)
