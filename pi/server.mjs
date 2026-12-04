import http from 'node:http';
import { randomUUID } from 'node:crypto';
import mqtt from 'mqtt';

const broker = mqtt.connect(process.env.MQTT_URL || 'mqtt://192.168.1.10:1883', {
  clean: true, queueQoSZero: false, resubscribe: false, keepalive: 5
});
const feeds = ['status', 'distance', 'movement', 'obstacle', 'telemetry'];
let ready = false;
let epoch = randomUUID();
const sequences = new Map();
const samples = new Map();
function invalidate() {
  epoch = randomUUID();
  sequences.clear();
  samples.clear();
}
broker.on('close', () => { ready = false; invalidate(); });
broker.on('error', error => console.error('MQTT:', error.message));
broker.on('connect', () => {
  broker.subscribe(feeds.map(f => 'nyxie/' + f), {qos: 0}, (error, grants) => {
    ready = !error && grants?.length === feeds.length && grants.every(g => g.qos === 0);
  });
});
broker.on('message', (topic, bytes) => {
  const feed = topic.slice(6);
  if (!feeds.includes(feed)) return;
  const value = bytes.toString();
  if (feed === 'status' && samples.get(feed) !== value) invalidate();
  samples.delete(feed);
  samples.set(feed, value);
});

http.createServer((req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const url = new URL(req.url, 'http://localhost');
  const online = Boolean(ready && broker.connected);
  if (req.method === 'GET' && url.pathname === '/state') {
    res.setHeader('Content-Type', 'application/json');
    return res.end(JSON.stringify({online, epoch, time: Date.now(), samples: [...samples]}));
  }
  if (req.method !== 'POST' || url.pathname !== '/command') {
    res.writeHead(404); return res.end();
  }
  const q = url.searchParams;
  const cmd = q.get('cmd') || '';
  const id = q.get('id') || '';
  const seq = Number(q.get('seq'));
  if (!/^[FBLRS]$/.test(cmd) || !/^[a-z0-9-]{1,64}$/.test(id) || !Number.isSafeInteger(seq) || seq < 1) {
    res.writeHead(400); return res.end();
  }
  if (!online) { res.writeHead(503); return res.end(); }
  const age = Date.now() - Number(q.get('time'));
  if (q.get('epoch') !== epoch || seq <= (sequences.get(id) || 0) ||
      (cmd !== 'S' && (age < 0 || age > 350 || samples.get('status')?.trim().toLowerCase() !== 'online'))) {
    res.writeHead(409); return res.end();
  }
  sequences.set(id, seq);
  broker.publish('nyxie/command', cmd, {qos: 0, retain: false});
  res.writeHead(204); res.end();
}).listen(Number(process.env.PORT || 8080), '0.0.0.0');
