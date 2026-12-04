import http from 'node:http';
import { randomUUID } from 'node:crypto';
import mqtt from 'mqtt';

const topic = name => 'nyxie/' + name;
const bus = mqtt.connect(process.env.MQTT_URL || 'mqtt://192.168.45.149:1883', {
  protocolVersion: 4, clean: true, queueQoSZero: false, resubscribe: false,
});
const feeds = ['status', 'telemetry', 'distance', 'movement', 'obstacle'];
let ready = false, online = false, epoch = randomUUID(), lastSeq = 0;
let telemetry = {}, stopTimer;

function resetSession() {
  clearTimeout(stopTimer);
  epoch = randomUUID();
  lastSeq = 0;
  telemetry = {};
}

bus.on('close', () => {
  ready = false;
  online = false;
  resetSession();
});
bus.on('error', err => console.error(err.message));
bus.on('connect', () => {
  bus.subscribe(feeds.map(topic), {qos:0}, (err, grants) => {
    ready = bus.connected && !err && grants?.length === feeds.length &&
      grants.every(grant => grant.qos === 0);
  });
});
bus.on('message', (name, bytes) => {
  const value = bytes.toString();
  if (name === topic('status')) {
    resetSession();
    online = value === 'online';
    return;
  }
  if (!online) return;
  if (name === topic('telemetry')) {
    try {
      const data = JSON.parse(value);
      if (data && typeof data === 'object' && !Array.isArray(data)) telemetry = data;
    } catch { /* Ignore incomplete UART frames. */ }
    return;
  }
  for (const key of ['distance','movement','obstacle']) {
    if (name === topic(key)) telemetry[key] = value;
  }
});

function publishCommand(cmd) {
  clearTimeout(stopTimer);
  bus.publish(topic('command'), cmd, {retain:false, qos:0});
  if (cmd !== 'S') {
    stopTimer = setTimeout(() => {
      if (bus.connected && online) bus.publish(topic('command'), 'S', {retain:false,qos:0});
      epoch = randomUUID();
      lastSeq = 0;
    }, 350);
  }
}
http.createServer(async (req, res) => {
  function reply(code, data = {}) {
    res.writeHead(code, {'Content-Type':'application/json','Cache-Control':'no-store'});
    res.end(JSON.stringify(data));
  }
  try {

    if (req.method === 'GET' && req.url === '/state') {
      return reply(200, {ready, online, epoch, lastSeq, now:Date.now(), telemetry});
    }
    if (req.method !== 'POST' || req.url !== '/command') return reply(404);
    if (!req.headers['content-type']?.startsWith('application/json')) return reply(415);
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 4096) return reply(413);
    }
    const data = JSON.parse(body);
    if (!data || typeof data !== 'object') return reply(400);

    if (!ready || !bus.connected) return reply(503);
    const {cmd, seq, until} = data;
    if (!online || data.epoch !== epoch || !Number.isSafeInteger(seq) || seq <= lastSeq ||
        !Number.isSafeInteger(until) || until <= Date.now() || until > Date.now()+400) return reply(409);
    if (typeof cmd !== 'string' || cmd.length !== 1 || !'FBLRS'.includes(cmd)) return reply(400);
    lastSeq = seq;
    publishCommand(cmd);
    reply(202);
  } catch { reply(400); }
}).listen(Number(process.env.PORT || 8080), '0.0.0.0', function () {
  console.log('NYXIE HTTP port', this.address().port);
});


