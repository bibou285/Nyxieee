import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import packet from 'mqtt-packet';

test('HTTP drive, telemetry and stale command rejection through an MQTT ESP32 test peer', {timeout:10000}, async t => {
  const options = {protocolVersion:4};
  const published = [];
  let socket;
  const broker = net.createServer(s => {
    socket = s;
    const parser = packet.parser(options);
    s.on('data', chunk => parser.parse(chunk));
    const send = msg => s.write(packet.generate(msg,options));
    parser.on('packet', msg => {
      if (msg.cmd === 'connect') send({cmd:'connack',returnCode:0});
      if (msg.cmd === 'subscribe') send({cmd:'suback',messageId:msg.messageId,granted:msg.subscriptions.map(() => 0)});
      if (msg.cmd === 'publish') {
        published.push(msg);

      }
    });
  });
  broker.listen(0,'127.0.0.1');
  await once(broker,'listening');
  const proc = spawn(process.execPath,['bridge/server.mjs'],{env:{...process.env,PORT:'0',
    MQTT_URL:'mqtt://127.0.0.1:'+broker.address().port}});
  t.after(() => { proc.kill(); socket?.destroy(); broker.close(); });
  const [line] = await once(proc.stdout,'data');
  const base = 'http://127.0.0.1:'+String(line).trim().split(' ').at(-1);
  const state = async () => (await fetch(base+'/state')).json();
  const post = (path,data) => fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  for (let i=0; i<100 && !(await state()).ready; i++) await sleep(10);
  function robot(feed, value) {
    socket.write(packet.generate({cmd:'publish',topic:'nyxie/'+feed,payload:value,qos:0},options));
  }
  robot('status','online');
  robot('telemetry','{"distance":-1,"trapped":true}');
  robot('movement','F');
  for(let i=0;i<40 && (await state()).telemetry.movement !== 'F';i++) await sleep(10);
  const initial = await state();
  assert.equal(initial.online,true);
  assert.deepEqual(initial.telemetry,{distance:-1,trapped:true,movement:'F'});
  const command = (seq,cmd) => post('/command',{seq,cmd,epoch:initial.epoch,until:Date.now()+220});
  assert.equal((await command(1,'F')).status,202);
  assert.equal((await command(1,'R')).status,409);
  await sleep(450);
  assert.deepEqual(published.map(m=>[m.topic,m.payload.toString(),m.retain]),
    [['nyxie/command','F',false],['nyxie/command','S',false]]);
  assert.equal((await command(2,'F')).status,409);
  robot('status','offline');
  for(let i=0;i<40 && (await state()).online;i++) await sleep(10);
  assert.deepEqual((await state()).telemetry,{});
  assert.equal((await state()).online,false);
});
