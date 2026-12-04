import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, ScrollView, StatusBar, StyleSheet as S, Text, TextInput, View } from 'react-native';
import { createHold, decode, Direction, Readings } from './controller';

const proposed = 'http://192.168.45.149:8080';
export default function App() {
  const [draft, setDraft] = useState(proposed);
  const [endpoint, setEndpoint] = useState(proposed);
  const [invalid, setInvalid] = useState(false);
  const [foreground, setForeground] = useState(AppState.currentState !== 'background');
  const [connection, setConnection] = useState('Connecting');
  const [values, setValues] = useState<Readings>({});
  const send = useRef<(cmd: Direction | 'S') => boolean>(() => false);
  const hold = useMemo(() => createHold(cmd => send.current(cmd)), []);
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state !== 'active') hold.stop();
      setForeground(state === 'active');
    });
    const blur = AppState.addEventListener('blur', () => hold.stop());
    return () => { sub.remove(); blur.remove(); };
  }, [hold]);

  useEffect(() => {
    setValues({});
    if (!foreground) { setConnection('Paused'); return; }
    let alive = true, online = false, epoch = '', seq = 0, offset = 0, lastState = 0;
    let timer: ReturnType<typeof setTimeout>;
    function disconnect() {
      online = false;
      hold.cancel();
      setValues({});
      setConnection('Disconnected');
    }
    send.current = cmd => {
      if (!online || Date.now() - lastState > 650 ||
          (cmd !== 'S' && AppState.currentState !== 'active')) return false;
      const number = ++seq;
      void fetch(endpoint + '/command', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({cmd, epoch, seq:number, until:Date.now()+offset+250}),
      }).then(response => {
        if (alive && !response.ok && number === seq) disconnect();
      }).catch(() => { if (alive && number === seq) disconnect(); });
      return true;
    };
    async function poll() {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 600);
      try {
        const response = await fetch(endpoint + '/state', {signal:controller.signal});
        if (!response.ok) throw Error();
        const state = await response.json();
        if (!alive) return;
        if (typeof state.epoch !== 'string' || !Number.isFinite(state.now)) throw Error();
        if (state.epoch !== epoch || !state.online || !state.ready) hold.cancel();
        seq = state.epoch === epoch ? Math.max(seq, state.lastSeq) : state.lastSeq;
        epoch = state.epoch;
        online = state.online && state.ready;
        lastState = Date.now();
        offset = state.now - lastState;
        setConnection(state.ready ? 'Connected' : 'Broker offline');
        setValues({...decode('nyxie/telemetry', JSON.stringify(state.telemetry || {})),
          status: state.ready ? (online ? 'online' : 'offline') : 'Unknown'});
      } catch { if (alive) disconnect(); }
      finally {
        clearTimeout(timeout);
        if (alive) timer = setTimeout(poll, 200);
      }
    }
    setConnection('Connecting');
    void poll();
    return () => {
      if (online) hold.stop();
      alive = false;
      hold.cancel();
      send.current = () => false;
      clearTimeout(timer);
    };
  }, [endpoint, foreground, hold]);
  const enabled = foreground && connection === 'Connected' && values.status?.toLowerCase() === 'online';
  function direction(cmd: Direction, label: string) {
    return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={!enabled}
      onPressIn={() => hold.press(cmd)} onPressOut={() => hold.stop(cmd)}
      style={({pressed}) => [s.key, !enabled && s.disabled, pressed && s.pressed]}>
      <Text style={s.keyText}>{label}</Text></Pressable>;
  }
  return <ScrollView style={s.page} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
    <StatusBar barStyle="light-content" />
    <Text style={s.title}>NYXIE</Text>
    <Text style={s.sub}>Pi / MQTT · {connection}     Robot · {values.status || 'Unknown'}</Text>
    <View style={s.panel}><Text style={s.heading}>Drive</Text>
      <Text style={s.sub}>Hold to move · Release to stop</Text>
      <View style={s.row}>{direction('F','↑ Forward')}</View>
      <View style={s.row}>{direction('L','← Left')}{direction('R','Right →')}</View>
      <View style={s.row}>{direction('B','↓ Backward')}</View>
      <Pressable accessibilityRole="button" onPressIn={() => hold.stop()} style={s.stop}><Text style={s.keyText}>STOP</Text></Pressable>
    </View>
    <View style={s.panel}><Text style={s.heading}>Telemetry</Text>
      {values.trapped === 'Yes' && <Text accessibilityRole="alert" style={s.alert}>TRAPPED</Text>}
      {([['distance','Ultrasonic distance'],['movement','Movement'],['obstacle','Obstacle detected'],['danger_level','Danger level'],['automatic_action','Automatic action'],['mode','Mode'],['trapped','Trapped']] as const)
        .filter(([k]) => ['distance','movement','obstacle'].includes(k) || values[k])
        .map(([k,label]) => <View key={k} style={s.metric}><Text style={s.sub}>{label}</Text><Text style={s.value}>{values[k] || 'Unknown'}</Text></View>)}
    </View>
    <View style={s.panel}><Text style={s.heading}>Connection settings</Text><Text style={s.sub}>Raspberry Pi HTTP URL</Text>
      <TextInput accessibilityLabel="Raspberry Pi HTTP URL" value={draft} onChangeText={setDraft} autoCapitalize="none" autoCorrect={false} style={s.input}/>
      {invalid && <Text style={s.alert}>Use the Pi HTTP address, for example http://192.168.45.149:8080. Port 1883 serves MQTT.</Text>}
      <Pressable accessibilityRole="button" style={s.key} onPress={() => {
        try { const url = new URL(draft.trim()); if (!['http:','https:'].includes(url.protocol) || !url.hostname || url.port === '1883') throw Error();
          setInvalid(false); setEndpoint(url.origin); } catch { setInvalid(true); }
      }}><Text style={s.keyText}>Apply address</Text></Pressable>
    </View>
  </ScrollView>;
}
const s = S.create({
  page:{flex:1,backgroundColor:'#100c1c'},content:{paddingHorizontal:20,paddingTop:56,paddingBottom:48,gap:12},
  title:{fontSize:42,fontWeight:'900',letterSpacing:4,color:'#eee5ff'},sub:{fontSize:14,color:'#cebfdc'},
  panel:{backgroundColor:'#21192f',borderRadius:18,padding:16,gap:10},heading:{fontSize:20,fontWeight:'700',color:'#faf6ff'},
  row:{flexDirection:'row',justifyContent:'center',gap:10},key:{minWidth:120,padding:14,alignItems:'center',backgroundColor:'#59417c',borderRadius:12},
  disabled:{opacity:0.5},pressed:{backgroundColor:'#8458c4'},keyText:{fontWeight:'700',fontSize:17,color:'white'},
  stop:{backgroundColor:'#bb2d49',padding:18,alignItems:'center',borderRadius:12},alert:{color:'#ff9cae',fontWeight:'800'},
  metric:{flexDirection:'row',justifyContent:'space-between',gap:10},value:{color:'white',flexShrink:1,textAlign:'right'},
  input:{backgroundColor:'#100c1c',borderRadius:8,color:'white',padding:12,fontSize:16},
});


