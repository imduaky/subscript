import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import dgram from 'node:dgram';
import net from 'node:net';
import dnsPacket from 'dns-packet';
import { createEncryptionLayer } from '../src/crypto/encryption.js';
import { createDatabase } from '../src/db/database.js';
import { executeScriptPipeline } from '../src/sandbox/runner.js';
import {
  clearResolverCache,
  createHostResolver,
  parseEcsSubnet,
  parseResolverSpec,
} from '../src/sandbox/resolver.js';

function setupDb() {
  const enc = createEncryptionLayer(crypto.randomBytes(32));
  const db = createDatabase(':memory:', enc, {
    ownerUsername: 'admin',
    ownerPassword: 'password123',
  });
  const ownerRow = db.raw.prepare(`SELECT * FROM users WHERE username = 'admin'`).get();
  const owner = { id: ownerRow.id, username: ownerRow.username, role: 'owner', isOwner: true };

  const userId = crypto.randomUUID();
  const now = Date.now();
  db.raw
    .prepare(
      `INSERT INTO users (id, username, password_hash, role, created_at, updated_at)
       VALUES (?, 'alice', 'x', 'user', ?, ?)`,
    )
    .run(userId, now, now);
  const regularUser = { id: userId, username: 'alice', role: 'user', isOwner: false };
  return { db, owner, regularUser };
}

function buildDnsResponsePacket(queryPacket, { answers = [], aa = false } = {}) {
  return dnsPacket.encode({
    type: 'response',
    id: queryPacket.id,
    flags:
      dnsPacket.RECURSION_DESIRED |
      dnsPacket.RECURSION_AVAILABLE |
      (aa ? dnsPacket.AUTHORITATIVE_ANSWER : 0),
    questions: queryPacket.questions,
    answers,
  });
}

test('parseResolverSpec parses URL schemes, plain host/IP, defaults, and rejects unsupported/conflicting protocols', () => {
  const doh1 = parseResolverSpec('https://1.1.1.1:443');
  assert.equal(doh1.type, 'doh');
  assert.equal(doh1.host, '1.1.1.1');
  assert.equal(doh1.port, 443);
  assert.equal(doh1.path, '/dns-query');
  assert.equal(doh1.cache, true);

  const doh2 = parseResolverSpec('https://dns.google/resolve', { cache: false });
  assert.equal(doh2.type, 'doh');
  assert.equal(doh2.path, '/resolve');
  assert.equal(doh2.cache, false);

  const udp1 = parseResolverSpec('udp://1.1.1.1:53');
  assert.equal(udp1.type, 'udp');
  assert.equal(udp1.port, 53);

  const plain = parseResolverSpec('8.8.8.8', { type: 'tcp', subnet: '1.2.3.4/24' });
  assert.equal(plain.type, 'tcp');
  assert.equal(plain.port, 53);
  assert.equal(plain.subnet, '1.2.3.4/24');

  const dot = parseResolverSpec('tls://1.1.1.1');
  assert.equal(dot.type, 'dot');
  assert.equal(dot.port, 853);

  assert.throws(() => parseResolverSpec('ftp://1.1.1.1'), /Unsupported/i);
  assert.throws(() => parseResolverSpec('http://1.1.1.1/dns-query'), /Unsupported/i);
  assert.throws(() => parseResolverSpec('1.1.1.1', { type: 'quic' }), /Unsupported/i);
  assert.throws(() => parseResolverSpec('https://1.1.1.1', { type: 'udp' }), /conflict|mismatch/i);
});

test('parseEcsSubnet validates and masks IPv4 and IPv6 subnets', () => {
  const v4 = parseEcsSubnet('198.51.100.123/24');
  assert.equal(v4.family, 1);
  assert.equal(v4.sourcePrefixLength, 24);
  assert.equal(v4.ip, '198.51.100.0');

  const v4Bare = parseEcsSubnet('198.51.100.77');
  assert.equal(v4Bare.sourcePrefixLength, 24);
  assert.equal(v4Bare.ip, '198.51.100.0');

  const v6 = parseEcsSubnet('2001:db8:abcd:1234::99/56');
  assert.equal(v6.family, 2);
  assert.equal(v6.sourcePrefixLength, 56);
  assert.equal(v6.ip, '2001:db8:abcd:1200::');

  assert.throws(() => parseEcsSubnet('not-an-ip'));
  assert.throws(() => parseEcsSubnet('1.2.3.4/33'));
});

test('lib.createResolver works end-to-end inside isolated-vm (UDP, TCP, DoH, ECS, unified response, TTL cache, SSRF)', async () => {
  clearResolverCache();
  const { db, owner, regularUser } = setupDb();

  // Start local mock UDP DNS server
  const udpServer = dgram.createSocket('udp4');
  let udpQueries = 0;
  let lastUdpEcs = null;
  udpServer.on('message', (msg, rinfo) => {
    udpQueries += 1;
    const req = dnsPacket.decode(msg);
    const optRec = (req.additionals || []).find((r) => r.type === 'OPT');
    const ecsOpt = optRec?.options?.find((o) => o.type === 'CLIENT_SUBNET' || o.code === 8);
    if (ecsOpt) lastUdpEcs = ecsOpt;

    const q = req.questions[0];
    const answers =
      q.type === 'A'
        ? [
            { type: 'CNAME', name: q.name, ttl: 60, data: 'alias.example.net' },
            { type: 'A', name: q.name, ttl: 120, data: '104.16.132.229' },
          ]
        : [{ type: 'AAAA', name: q.name, ttl: 180, data: '2606:4700::6810:84e5' }];
    const resp = buildDnsResponsePacket(req, { answers, aa: true });
    udpServer.send(resp, rinfo.port, rinfo.address);
  });
  await new Promise((resolve) => udpServer.bind(0, '127.0.0.1', resolve));
  const udpPort = udpServer.address().port;

  // Start local mock TCP DNS server
  let tcpQueries = 0;
  const tcpSockets = new Set();
  const tcpServer = net.createServer((socket) => {
    tcpSockets.add(socket);
    socket.on('close', () => tcpSockets.delete(socket));
    let buf = Buffer.alloc(0);
    socket.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (buf.length >= 2) {
        const len = buf.readUInt16BE(0);
        if (buf.length >= 2 + len) {
          tcpQueries += 1;
          const req = dnsPacket.decode(buf.subarray(2, 2 + len));
          const q = req.questions[0];
          const resp = buildDnsResponsePacket(req, {
            answers: [{ type: 'A', name: q.name, ttl: 90, data: '1.1.1.1' }],
            aa: false,
          });
          socket.end(dnsPacket.streamEncode(dnsPacket.decode(resp)));
        }
      }
    });
  });
  await new Promise((resolve) => tcpServer.listen(0, '127.0.0.1', resolve));
  const tcpPort = tcpServer.address().port;

  // Mock DoH fetchImpl
  let dohQueries = 0;
  let lastDohEcs = null;
  const mockDohFetch = async (_url, init) => {
    dohQueries += 1;
    const req = dnsPacket.decode(Buffer.from(init.body));
    const optRec = (req.additionals || []).find((r) => r.type === 'OPT');
    const ecsOpt = optRec?.options?.find((o) => o.type === 'CLIENT_SUBNET' || o.code === 8);
    if (ecsOpt) lastDohEcs = ecsOpt;
    const q = req.questions[0];
    const resp = buildDnsResponsePacket(req, {
      answers:
        q.type === 'A'
          ? [{ type: 'A', name: q.name, ttl: 60, data: '93.184.216.34' }]
          : [{ type: 'AAAA', name: q.name, ttl: 60, data: '2606:2800:220:1:248:1893:25c8:1946' }],
      aa: true,
    });
    return {
      ok: true,
      status: 200,
      arrayBuffer: async () => resp.buffer.slice(resp.byteOffset, resp.byteOffset + resp.byteLength),
    };
  };

  try {
    // 1. Owner script can query UDP, TCP, DoH, IP literals, ECS subnet, and toggle cache
    const script = {
      id: 'dns-test-1',
      ownerId: null,
      name: 'DNS Test',
      code: `
        export async function produce({ lib, request, response }) {
          const udp = lib.createResolver('udp://127.0.0.1:${udpPort}', { subnet: request.ip });
          const resA1 = await udp.rA('cloudflare.com');
          const resA2 = await udp.rA('cloudflare.com'); // should hit resolver cache!
          const resAAAA1 = await udp.rAAAA('cloudflare.com');
          const allAddrs = await udp.r('cloudflare.com'); // both cached, returns flat string[]

          const noCache = lib.createResolver('udp://127.0.0.1:${udpPort}', { cache: false });
          const freshA = await noCache.rA('cloudflare.com', { subnet: '203.0.113.55/24' });

          const tcp = lib.createResolver('127.0.0.1:${tcpPort}', { type: 'tcp' });
          const tcpRes = await tcp.rA('one.one.one.one');

          const doh = lib.createResolver('https://1.1.1.1:443');
          const dohAddrs = await doh.r('example.com', { subnet: '198.51.100.10/24' });

          const literalArr = await doh.r('8.8.8.8');
          const literalA = await doh.rA('8.8.8.8');

          let badProtoErr = '';
          try {
            lib.createResolver('ftp://1.1.1.1');
          } catch (e) {
            badProtoErr = e.message;
          }

          response.send({
            resA1,
            resA2,
            resAAAA1,
            allAddrs,
            freshA,
            tcpRes,
            dohAddrs,
            literalArr,
            literalA,
            badProtoErr,
          });
        }
      `,
    };

    const { response, audit } = await executeScriptPipeline({
      scripts: [script],
      user: owner,
      db,
      request: { ip: '198.51.100.42', headers: {} },
      options: { securityAudit: true, dnsFetchImpl: mockDohFetch },
    });

    assert.equal(response.statusCode, 200);
    const body = JSON.parse(response.body);

    // Pure single DNS response format for rA / rAAAA
    assert.deepEqual(body.resA1.question, [{ name: 'cloudflare.com', type: 'A' }]);
    assert.equal(body.resA1.answer.length, 1);
    assert.equal(body.resA1.answer[0].question, 'cloudflare.com');
    assert.equal(body.resA1.answer[0].type, 'A');
    assert.equal(body.resA1.answer[0].content, '104.16.132.229');
    assert.equal(body.resA1.answer[0].ttl, 120);
    assert.equal(body.resA1.authorized, true);
    assert.equal(body.resA1.rcode, 'NOERROR');
    assert.equal(body.resA1.cached, false);

    // Cache hit on second rA call!
    assert.equal(body.resA2.cached, true);
    assert.equal(body.resA2.answer[0].content, '104.16.132.229');

    // rAAAA pure response
    assert.equal(body.resAAAA1.answer[0].type, 'AAAA');
    assert.equal(body.resAAAA1.answer[0].content, '2606:4700::6810:84e5');

    // r() returns flat getaddrinfo-style string[] of IPv4 + IPv6
    assert.deepEqual(body.allAddrs, ['104.16.132.229', '2606:4700::6810:84e5']);

    // cache: false bypassed cache & sent query-level ECS subnet
    assert.equal(body.freshA.cached, false);
    assert.equal(body.freshA.answer[0].content, '104.16.132.229');
    assert.equal(lastUdpEcs?.ip, '203.0.113.0');
    assert.equal(udpQueries, 3); // 1 for resA1, 0 for resA2 (cached), 1 for resAAAA1, 0 for allAddrs (cached), 1 for freshA

    // TCP verified
    assert.equal(tcpQueries, 1);
    assert.equal(body.tcpRes.answer[0].content, '1.1.1.1');
    assert.equal(body.tcpRes.authorized, false);

    // DoH verified with ECS & flat r() return
    assert.equal(dohQueries, 2);
    assert.equal(lastDohEcs?.ip, '198.51.100.0');
    assert.deepEqual(body.dohAddrs, ['93.184.216.34', '2606:2800:220:1:248:1893:25c8:1946']);

    // IP literal fast-path
    assert.deepEqual(body.literalArr, ['8.8.8.8']);
    assert.deepEqual(body.literalA.answer, [
      { question: '8.8.8.8', type: 'A', content: '8.8.8.8', ttl: 0 },
    ]);

    // Unsupported protocol rejected eagerly
    assert.match(body.badProtoErr, /Unsupported/i);
    assert.ok(audit.permissions.some((p) => p.startsWith('network.dns:')));

    // 2. Regular (non-owner) user is blocked from querying loopback/private DNS servers (SSRF)
    const ssrfScript = {
      id: 'dns-ssrf',
      ownerId: regularUser.id,
      name: 'SSRF DNS',
      code: `export async function produce({ lib, response }) {
        const r = lib.createResolver('udp://127.0.0.1:${udpPort}');
        response.send(await r.rA('example.com'));
      }`,
    };
    await assert.rejects(
      () => executeScriptPipeline({ scripts: [ssrfScript], user: regularUser, db }),
      /private or reserved IP|Blocked/i,
    );

    // Direct host resolver sanity check
    const hostRes = createHostResolver(`udp://127.0.0.1:${udpPort}`, { cache: false }, { allowPrivateDns: true });
    const hostA = await hostRes.rA('cloudflare.com');
    assert.equal(hostA.answer[0].content, '104.16.132.229');

    // Partial failure resilience: r() returns IPv4 addresses even when AAAA transport fails
    const partialFailFetch = async (_url, init) => {
      const req = dnsPacket.decode(Buffer.from(init.body));
      const q = req.questions[0];
      if (q.type === 'AAAA') {
        return { ok: false, status: 500, arrayBuffer: async () => new ArrayBuffer(0) };
      }
      const resp = buildDnsResponsePacket(req, {
        answers: [{ type: 'A', name: q.name, ttl: 60, data: '198.51.100.7' }],
        aa: false,
      });
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => resp.buffer.slice(resp.byteOffset, resp.byteOffset + resp.byteLength),
      };
    };
    const partialRes = createHostResolver('https://1.1.1.1', { cache: false }, { fetchImpl: partialFailFetch });
    const partialAddrs = await partialRes.r('partial.example.com');
    assert.deepEqual(partialAddrs, ['198.51.100.7']);
  } finally {
    udpServer.close();
    for (const s of tcpSockets) s.destroy();
    tcpServer.close();
    db.close();
    clearResolverCache();
  }
});
