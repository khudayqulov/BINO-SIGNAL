import asyncio

import httpx

from app.availability import Availability, check
from scripts.audit_aws_readonly_v153 import traffic_flags


def test_outage_then_recovery_with_telegram_retry():
    async def scenario():
        sent = []
        state = Availability()

        async def send(chat, text):
            sent.append((chat, text))
            if len(sent) == 1:
                raise RuntimeError('offline')

        for healthy in [False, True, False, False, False, False, True, True]:
            await state.update(healthy, {123}, send)
        assert len(sent) == 3
        assert sent[0] == sent[1] and sent[2][1].startswith('✅')

    asyncio.run(scenario())


def test_health_response_is_checked():
    async def scenario():
        for code, data, ok in [(200, {'ok': True}, True), (200, {}, False), (503, {'ok': True}, False)]:
            transport = httpx.MockTransport(lambda request: httpx.Response(code, json=data))
            async with httpx.AsyncClient(transport=transport) as client:
                assert await check(client, 'https://example.test/healthz') is ok

    asyncio.run(scenario())


def test_nginx_read_only_summary():
    text = '''limit_req_zone $binary_remote_addr zone=login:10m rate=4r/s;
    server { limit_req zone=login; # limit_conn zone 8;
    client_max_body_size 12m; }'''
    flags = traffic_flags(text)
    assert flags['request_rate'] and flags['body_size'] and not flags['connection_limit']
    assert not traffic_flags(text + ' limit_req_dry_run on;')['request_rate']
    assert not traffic_flags('# limit_req zone=login;')['request_rate']


def test_health_timeout_counts_as_failure():
    async def timeout(request):
        raise asyncio.TimeoutError()

    async def scenario():
        async with httpx.AsyncClient(transport=httpx.MockTransport(timeout)) as client:
            assert not await check(client, 'https://example.test/healthz')

    asyncio.run(scenario())
