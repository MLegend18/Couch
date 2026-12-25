// Couch client: lobby, synced YouTube player, chat, reactions, and WebRTC go-live.
const $ = (s) => document.querySelector(s);
const socket = io({ autoConnect: false, transports: ['websocket', 'polling'], tryAllTransports: true }); // websocket first = faster

let ICE = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }] };
let hasRelay = false;
// Ask the server for relay (TURN) servers so phones on cell data can connect.
fetch('/ice').then((r) => r.json()).then((d) => {
  if (Array.isArray(d?.servers) && d.servers.length) ICE = { iceServers: d.servers };
  hasRelay = !!d?.relay;
}).catch(() => {});

// In-app browsers (Instagram, Messenger, Snapchat, TikTok…) usually block the camera.
const inAppBrowser = /Instagram|FBAN|FBAV|FB_IAB|Messenger|Snapchat|TikTok|musical_ly|Line\/|Twitter|LinkedInApp/i.test(navigator.userAgent);

let myId = null;
let roomCode = null;

// ---------- Lobby ----------
const params = new URLSearchParams(location.search);
const randomCode = () => Array.from({ length: 5 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');
$('#roomInput').value = (params.get('room') || '').toUpperCase();
try { $('#nameInput').value = localStorage.getItem('couch:name') || ''; } catch {}
$('#randomBtn').onclick = () => { $('#roomInput').value = randomCode(); };

$('#joinForm').onsubmit = (e) => {
  e.preventDefault();
  const name = $('#nameInput').value.trim();
  const room = $('#roomInput').value.trim() || randomCode();
  try { localStorage.setItem('couch:name', name); } catch {}
  socket.connect();
  socket.emit('join', { name, room, entrance: getEntrance() }, (res) => {
    if (res?.error) { $('#lobbyError').textContent = res.error; socket.disconnect(); return; }
    myId = res.you;
    roomCode = res.room;
    history.replaceState(null, '', `?room=${roomCode}`);
    $('#roomCode').textContent = roomCode;
    $('#lobby').classList.add('hidden');
    $('#app').classList.remove('hidden');
    res.chat.forEach(addMessage);
    if (res.video) applyState(res.video);
    res.broadcasters.forEach(onLiveStarted);
    onJoinedSocial(res);
    onJoinedExtras(res);
  });
};

$('#copyLink').onclick = async () => {
  const link = `${location.origin}${location.pathname}?room=${roomCode}`;
  try { await navigator.clipboard.writeText(link); toast('Invite link copied'); }
  catch { toast(link); }
};

// ---------- People + chat ----------
socket.on('roster', (list) => {
  const box = $('#people');
  box.innerHTML = '';
  list.forEach((p) => {
    const el = document.createElement('button');
    el.className = 'person' + (p.id === myId ? ' me' : '') + (p.live ? ' live' : '');
    el.textContent = p.id === myId ? `${p.name} (you)` : p.name;
    const awards = (shelves.get(p.name) || []).filter((x) => x.award).reduce((n, x) => n + x.count, 0);
    if (awards) el.textContent += ` 🏆${awards > 1 ? awards : ''}`;
    el.title = `Do something to ${p.name}`;
    el.onclick = () => openActions(p.id, p.name);
    box.appendChild(el);
  });
});

function addMessage(m) {
  const li = document.createElement('li');
  if (m.sys) { li.className = 'sys'; li.textContent = m.text; }
  else if (m.act) {
    li.className = `act${m.kind === 'award' ? ' award' : ''}`;
    const e = document.createElement('span'); e.className = 'act-emoji'; e.textContent = m.emoji;
    const t = document.createElement('span'); t.textContent = m.text;
    li.append(e, t);
  } else {
    const b = document.createElement('b');
    b.textContent = m.name;
    const t = document.createElement('span');
    t.textContent = m.text;
    styleMessage(b, t, m.style);
    if (m.id) { b.classList.add('who'); b.title = `Do something to ${m.name}`; b.onclick = () => openActions(m.id, m.name); }
    li.append(b, t);
  }
  const list = $('#messages');
  const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
  list.appendChild(li);
  if (atBottom) list.scrollTop = list.scrollHeight;
}
socket.on('chat', addMessage);
socket.on('act', (m) => { if (m.kind === 'award') socket.emit('roster:refresh'); });
$('#chatForm').onsubmit = (e) => {
  e.preventDefault();
  const t = $('#chatInput').value.trim();
  if (t) socket.emit('chat', { text: t, style: myStyle() });
  $('#chatInput').value = '';
};


// Pop-up banner when someone joins, leaves, or goes live.
socket.on('presence', ({ type, name, line }) => {
  const el = document.createElement('div');
  el.className = `banner ${type === 'screen' ? 'live' : type}`;
  const icon = document.createElement('span'); icon.className = 'big';
  icon.textContent = type === 'join' ? '👋' : type === 'live' ? '🔴' : type === 'screen' ? '🖥️' : '🚪';
  const who = document.createElement('b'); who.textContent = name;
  const what = type === 'join' ? ` ${line || 'just pulled up to the couch'}` : type === 'live' ? ' is live now' : type === 'screen' ? ' is sharing their screen' : ' left the room';
  el.append(icon, who, document.createTextNode(what));
  const box = $('#banners');
  box.appendChild(el);
  while (box.children.length > 3) box.firstChild.remove();
  setTimeout(() => el.remove(), 4100);
});
socket.on('react', ({ emoji, name }) => {
  const f = document.createElement('div');
  f.className = 'floater';
  f.style.left = `${8 + Math.random() * 80}%`;
  f.textContent = emoji;
  const s = document.createElement('small'); s.textContent = name; f.appendChild(s);
  $('#floaters').appendChild(f);
  setTimeout(() => f.remove(), 2700);
});

let toastTimer;
function toast(text, ms = 2200) {
  const t = $('#toast');
  t.textContent = text; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

// ---------- Watch together (synced video; players live in players.js) ----------
let applyingRemote = false;
let remoteTimer = null;
let lastState = null; // { id, playing, time, at }

function showVideoError(code) {
  const msg = {
    2: "That link doesn't point to a valid video.",
    5: "This video can't play in this browser.",
    100: 'This video was removed or made private.',
    101: "The video's owner doesn't allow it to play on other websites. Try a different video.",
    150: "The video's owner doesn't allow it to play on other websites. Try a different video.",
    153: "YouTube blocked the player. Try reloading the page.",
    load: "YouTube's player couldn't load. Check your connection or turn off ad/content blockers, then reload.",
    file: "That link isn't a video this browser can play. It needs to be a direct link to a video file (like .mp4), or a YouTube, Vimeo or Twitch link. For other sites, use 🖥️ Share screen on a computer.",
    drive: 'Google Drive only allows this for videos shared with "Anyone with the link" and under about 100 MB. Try a smaller file, or upload it to YouTube as Unlisted.',
    vimeo: "Vimeo wouldn't play this one. It may be private or its owner may not allow it on other websites.",
    twitch: "Twitch's player couldn't load. Check your connection or turn off ad/content blockers, then reload.",
    offline: 'That Twitch channel is offline right now.',
    unsupported: "This video type isn't supported. Try refreshing the page.",
  }[code] || `Couldn't play this video (error ${code}). Try another link.`;
  $('#videoErrorText').textContent = msg;
  $('#videoError').classList.remove('hidden');
  $('#tapToPlay').classList.add('hidden');
}

// Phones (and some browsers) block videos that start by themselves with sound.
// If playback doesn't start, play muted and offer "Tap for sound"; if even that fails, show a big Tap to play.
let autoplayCheck = null;
function ensurePlaying() {
  clearTimeout(autoplayCheck);
  autoplayCheck = setTimeout(() => {
    if (!lastState?.playing || !playerReady) return;
    const st = player.getPlayerState();
    if (st === PS.PLAYING || st === PS.BUFFERING) return;
    suppress(1500);
    player.mute();
    player.playVideo();
    $('#soundBtn').classList.remove('hidden');
    setTimeout(() => {
      const st2 = player.getPlayerState();
      if (lastState?.playing && st2 !== PS.PLAYING && st2 !== PS.BUFFERING) {
        $('#tapToPlay').classList.remove('hidden');
      }
    }, 1500);
  }, 1500);
}
function suppress(ms) {
  applyingRemote = true;
  clearTimeout(remoteTimer);
  remoteTimer = setTimeout(() => (applyingRemote = false), ms);
}
$('#tapToPlay').onclick = () => {
  $('#tapToPlay').classList.add('hidden');
  if (!lastState) return;
  suppress(1500);
  player.unMute();
  if (!player.isLive()) player.seekTo(expectedTime(), true);
  player.playVideo();
  $('#soundBtn').classList.add('hidden');
};
$('#soundBtn').onclick = () => {
  player.unMute();
  if (lastState?.playing) player.playVideo();
  $('#soundBtn').classList.add('hidden');
};


// Where the room should be now, from the last state we know.
function expectedTime() {
  if (!lastState) return 0;
  return lastState.playing ? lastState.time + (performance.now() - lastState.at) / 1000 : lastState.time;
}
const stateNow = () => ({ ...lastState, time: expectedTime() });
const currentId = () => player?.getVideoData?.()?.video_id || null;

function applyState(s) {
  lastState = { id: s.id, playing: s.playing, time: s.time, at: performance.now() };
  $('#emptyScreen').classList.add('hidden');
  onVideoShown();
  if (s.by && !s.loaded) toast(`${s.by} ${s.playing ? 'played' : 'paused'}`);
  if (!playerReady) return; // onReady will apply it
  $('#tapToPlay').classList.add('hidden');
  if (currentId() !== s.id) {
    $('#videoError').classList.add('hidden');
    suppress(2500); // loading a new video takes longer
    if (s.playing) player.loadVideoById(s.id, s.time);
    else player.cueVideoById(s.id, s.time);
  } else {
    suppress(900);
    if (!player.isLive() && Math.abs(player.getCurrentTime() - s.time) > 1) player.seekTo(s.time, true);
    if (s.playing) player.playVideo(); else player.pauseVideo();
  }
  if (s.playing) ensurePlaying();
}
socket.on('video:state', applyState);

// The player's own events (buffering finishing, a phone pausing in the background…) are NOT broadcast.
// Only real button presses (Couch's controls, in features.js) change the room — so one slow
// connection can never drag everyone else backward.
function onStateChange(e) {
  if (e.data === PS.PLAYING) $('#tapToPlay').classList.add('hidden');
}

// Gently keep up with the room. Never while buffering, at most once every 8 seconds,
// and aim a little ahead so a slow connection has time to load.
let lastCorrection = 0;
let corrections = [];
let warnedSlow = false;
setInterval(() => {
  if (!playerReady || !lastState || applyingRemote || currentId() !== lastState.id || player.isLive()) return;
  const st = player.getPlayerState();
  const now = performance.now();
  if (st === PS.PAUSED && !lastState.playing) {
    if (Math.abs(player.getCurrentTime() - expectedTime()) > 1.5) { suppress(900); player.seekTo(expectedTime(), true); }
    return;
  }
  if (st !== PS.PLAYING || !lastState.playing || now - lastCorrection < 8000) return;
  const diff = player.getCurrentTime() - expectedTime();
  if (Math.abs(diff) <= 2.5) return;
  lastCorrection = now;
  suppress(1500);
  player.seekTo(expectedTime() + (diff < 0 ? 0.6 : 0), true);
  corrections = corrections.filter((t) => now - t < 90000).concat(now);
  if (corrections.length >= 4 && !warnedSlow) {
    warnedSlow = true;
    toast('Your connection is struggling to keep up. The video may lag behind for you — try Wi-Fi.', 6000);
  }
}, 1000);

$('#loadForm').onsubmit = (e) => {
  e.preventDefault();
  const link = parseVideoLink($('#urlInput').value);
  if (link.error) return toast(link.error, 6000);
  socket.emit('video:load', { id: link.key });
  $('#urlInput').value = '';
};
$('#syncBtn').onclick = () => socket.emit('video:sync', null, (v) => (v ? applyState(v) : toast('Nothing playing yet')));

// ---------- Go live (WebRTC). Up to 4 people live at once; each sends to every viewer. ----------
let localStream = null;
const peers = new Map(); // "ownerId>viewerId" -> { pc, chain }
const keyOf = (owner, viewer) => `${owner}>${viewer}`;

function closePeer(key) {
  const p = peers.get(key);
  if (p) { p.pc.close(); peers.delete(key); }
}
const signal = (to, key, data) => socket.emit('rtc:signal', { to, data: { ...data, key } });

function makePeer(key, remoteId) {
  const pc = new RTCPeerConnection(ICE);
  pc.onicecandidate = (e) => e.candidate && signal(remoteId, key, { candidate: e.candidate });
  const entry = { pc, chain: Promise.resolve() };
  peers.set(key, entry);
  return entry;
}

async function startLive(kind) {
  if (localStream) return;
  if (!navigator.mediaDevices?.getUserMedia || (kind === 'screen' && !navigator.mediaDevices.getDisplayMedia)) {
    return toast(kind === 'screen'
      ? "This browser can't share its screen. Phones can only go live with the camera."
      : inAppBrowser ? 'Open this link in Safari or Chrome to go live — this app blocks the camera.'
        : "This browser can't use the camera. Try Safari or Chrome.", 6000);
  }
  try {
    localStream = kind === 'screen'
      ? await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15, max: 30 }, width: { max: 1920 }, height: { max: 1080 } }, audio: true })
      : await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280, max: 1280 }, height: { ideal: 720, max: 720 }, frameRate: { ideal: 24, max: 30 }, facingMode: 'user' },
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
  } catch (err) {
    return toast(err.name === 'NotAllowedError'
      ? (inAppBrowser ? 'Open this link in Safari or Chrome to go live — this app blocks the camera.'
        : 'Camera was blocked. Allow camera access for this site in your browser settings, then try again.')
      : 'Could not start the camera — is another app using it?', 6000);
  }
  socket.emit('live:start', { kind }, (res) => {
    if (res?.error) { stopTracks(); return toast(res.error); }
    addTile(myId, kind === 'screen' ? 'You (sharing your screen)' : 'You', localStream, true);
    tileOf(myId)?.classList.toggle('mirror', kind === 'camera'); // selfie view, like a mirror
    $('#camBtn').classList.add('hidden'); $('#screenBtn').classList.add('hidden'); $('#stopBtn').classList.remove('hidden');
    localStream.getVideoTracks()[0].onended = stopLive; // browser "Stop sharing" button
    liveKind = kind;
    micOn = true; camOn = true;
    $('#micBtn').classList.toggle('hidden', localStream.getAudioTracks().length === 0); // screen share may have no audio
    $('#vidBtn').classList.remove('hidden');
    updateMediaButtons();
  });
}

function stopTracks() { localStream?.getTracks().forEach((t) => t.stop()); localStream = null; }
function stopLive() {
  if (!localStream) return;
  socket.emit('live:stop');
  stopTracks();
  [...peers.keys()].filter((k) => k.startsWith(`${myId}>`)).forEach(closePeer);
  removeTile(myId);
  $('#camBtn').classList.remove('hidden'); $('#screenBtn').classList.remove('hidden'); $('#stopBtn').classList.add('hidden');
  $('#micBtn').classList.add('hidden'); $('#vidBtn').classList.add('hidden');
}

// ---------- Mute mic / camera off while live ----------
let micOn = true;
let camOn = true;
let liveKind = 'camera';
function updateMediaButtons() {
  $('#micBtn').textContent = micOn ? '🎙️ Mute' : '🔇 Unmute';
  $('#micBtn').classList.toggle('off', !micOn);
  const screen = liveKind === 'screen';
  $('#vidBtn').textContent = camOn ? (screen ? '🙈 Hide screen' : '📷 Camera off') : (screen ? '🖥️ Show screen' : '📷 Camera on');
  $('#vidBtn').classList.toggle('off', !camOn);
  setTileMedia(myId, { mic: micOn, cam: camOn });
}
function sendMedia() {
  socket.emit('live:media', { mic: micOn, cam: camOn });
  updateMediaButtons();
}
function toggleMic() {
  if (!localStream || !localStream.getAudioTracks().length) return;
  micOn = !micOn;
  localStream.getAudioTracks().forEach((t) => (t.enabled = micOn));
  sendMedia();
  toast(micOn ? '🎙️ Mic on' : '🔇 You\'re muted');
}
function toggleCam() {
  if (!localStream) return;
  camOn = !camOn;
  localStream.getVideoTracks().forEach((t) => (t.enabled = camOn));
  sendMedia();
}
$('#micBtn').onclick = toggleMic;
$('#vidBtn').onclick = toggleCam;
socket.on('live:media', ({ id, mic, cam }) => setTileMedia(id, { mic, cam }));

function setTileMedia(id, { mic, cam }) {
  const t = tileOf(id);
  if (!t) return;
  t.querySelector('.flags').textContent = mic === false ? '🔇' : '';
  t.querySelector('.flags').title = mic === false ? 'Muted' : '';
  t.querySelector('.camoff').classList.toggle('hidden', cam !== false);
  t.querySelector('.camoff span').textContent = id === myId ? 'Your camera is off' : 'Camera off';
}

$('#camBtn').onclick = () => startLive('camera');
$('#screenBtn').onclick = () => startLive('screen');
$('#stopBtn').onclick = stopLive;

// I'm live and someone wants to watch -> send them an offer.
socket.on('live:viewer', async ({ id }) => {
  if (!localStream) return;
  const key = keyOf(myId, id);
  closePeer(key);
  const { pc } = makePeer(key, id);
  localStream.getTracks().forEach((t) => pc.addTrack(t, localStream));
  pc.addEventListener('connectionstatechange', () => { if (pc.connectionState === 'connected') capBitrates(); });
  await pc.setLocalDescription(await pc.createOffer());
  signal(id, key, { sdp: pc.localDescription });
});
socket.on('live:viewer-left', ({ id }) => { closePeer(keyOf(myId, id)); capBitrates(); });

// Your upload is shared between everyone watching you, so give each viewer a fair slice
// instead of letting the phone try to send more than its connection can carry.
function capBitrates() {
  if (!localStream) return;
  const out = [...peers.entries()].filter(([k]) => k.startsWith(`${myId}>`)).map(([, p]) => p.pc);
  if (!out.length) return;
  const screen = liveKind === 'screen';
  const budget = screen ? 3_000_000 : 2_500_000; // bits per second, total
  const each = Math.round(Math.max(250_000, Math.min(screen ? 2_500_000 : 1_500_000, budget / out.length)));
  out.forEach((pc) => pc.getSenders().forEach((s) => {
    if (s.track?.kind !== 'video') return;
    const p = s.getParameters();
    if (!p.encodings || !p.encodings.length) p.encodings = [{}];
    p.encodings[0].maxBitrate = each;
    p.degradationPreference = screen ? 'maintain-resolution' : 'balanced';
    s.setParameters(p).catch(() => {});
  }));
}

// Someone else went live -> make a tile and ask for their stream.
function onLiveStarted({ id, name, mic, cam, kind }) {
  if (id === myId) return;
  addTile(id, name, null, false, kind);
  setTileMedia(id, { mic, cam });
  socket.emit('live:watch', { id });
}
socket.on('live:started', onLiveStarted);
socket.on('live:ended', ({ id }) => { closePeer(keyOf(id, myId)); removeTile(id); });

// Offers/answers/candidates, handled in order per connection.
socket.on('rtc:signal', ({ from, data }) => {
  const key = data?.key;
  if (key !== keyOf(from, myId) && key !== keyOf(myId, from)) return;
  let entry = peers.get(key);
  if (!entry) {
    if (key !== keyOf(from, myId) || data.sdp?.type !== 'offer') return;
    entry = makePeer(key, from);
    entry.pc.ontrack = (e) => setTileStream(from, e.streams[0]);
    setTileStatus(from, 'Connecting…');
    entry.pc.onconnectionstatechange = () => {
      const st = entry.pc.connectionState;
      if (st === 'connected') setTileStatus(from, '');
      else if (st === 'failed') setTileStatus(from, hasRelay
        ? "Couldn't connect. Tap to retry."
        : "Couldn't connect: their network blocks direct video. Tap to retry. (Fix: add a relay server — see README.)", true);
      else if (st === 'disconnected') setTileStatus(from, 'Reconnecting…');
    };
  }
  entry.chain = entry.chain.then(async () => {
    const { pc } = entry;
    if (data.sdp) {
      await pc.setRemoteDescription(data.sdp);
      if (data.sdp.type === 'offer') {
        await pc.setLocalDescription(await pc.createAnswer());
        signal(from, key, { sdp: pc.localDescription });
      }
    } else if (data.candidate) {
      await pc.addIceCandidate(data.candidate).catch(() => {});
    }
  }).catch((err) => console.warn('WebRTC error', err));
});

// ---------- Live tiles ----------
const tileOf = (id) => document.getElementById(`tile-${id}`);
function addTile(id, name, stream, isSelf, kind = 'camera') {
  let t = tileOf(id);
  const isNew = !t;
  if (!t) {
    t = document.createElement('div');
    t.className = 'tile';
    t.id = `tile-${id}`;
    t.innerHTML = '<div class="live-head"><span class="badge">LIVE</span> <span class="nm"></span> <span class="flags"></span></div>'
      + '<video autoplay playsinline muted></video><div class="camoff hidden"><b>📷</b><span>Camera off</span></div>'
      + '<div class="status hidden"></div><button class="chip unmute">🔈 Tap for sound</button>'
      + '<button class="spotbtn" title="Make bigger">⤢</button>'
      + '<button class="stagebtn" title="Show in the big window">📺</button>';
    const v = t.querySelector('video');
    const b = t.querySelector('.unmute');
    // Shape the tile like the camera: phones send tall video, laptops wide.
    const fit = () => {
      if (!v.videoWidth || !v.videoHeight) return;
      const ar = Math.min(16 / 9, Math.max(9 / 16, v.videoWidth / v.videoHeight));
      t.style.setProperty('--ar', ar.toFixed(4));
      t.classList.toggle('portrait', ar < 1);
    };
    v.addEventListener('loadedmetadata', fit);
    v.addEventListener('resize', fit);
    // Tap a camera (or the ⤢ button) to make it big.
    t.querySelector('.spotbtn').onclick = (e) => { e.stopPropagation(); toggleSpot(t); };
    v.onclick = () => toggleSpot(t);
    t.querySelector('.camoff').onclick = () => toggleSpot(t);
    b.addEventListener('click', (e) => e.stopPropagation());
    // 📺 moves a camera or screen into the big window (and back). Not for your own (you'd see a mirror tunnel).
    const sb = t.querySelector('.stagebtn');
    if (isSelf) sb.remove();
    else sb.onclick = (e) => { e.stopPropagation(); stagedId === id ? unstageTile(id) : stageTile(id); };
    if (kind === 'screen') t.classList.add('screenshare');
    if (isSelf) b.remove();
    else b.onclick = () => { v.muted = !v.muted; v.play().catch(() => {}); b.textContent = v.muted ? '🔈 Tap for sound' : '🔊 Sound on'; };
    // Your own tile first, then others in the order they went live.
    isSelf ? $('#liveGrid').prepend(t) : $('#liveGrid').appendChild(t);
  }
  t.querySelector('.nm').textContent = isSelf ? name : (kind === 'screen' ? `${name}'s screen` : name);
  if (stream) setTileStream(id, stream);
  else if (!isSelf) setTileStatus(id, 'Connecting…');
  // A shared screen goes straight to the big window for everyone watching.
  if (isNew && !isSelf && kind === 'screen') stageTile(id);
  updateGrid();
}

// ---------- The big window ("stage") ----------
let stagedId = null;
function stageTile(id) {
  const t = tileOf(id);
  if (!t) return;
  if (stagedId && stagedId !== id) unstageTile(stagedId);
  if (t.classList.contains('spot')) unspot(t);
  t.classList.add('staged');
  $('#stage').appendChild(t);
  stagedId = id;
  document.body.classList.add('staged');
  const sb = t.querySelector('.stagebtn');
  sb.textContent = '⤡'; sb.title = 'Move to the side';
  t.querySelector('video').play().catch(() => {});
  updateGrid();
}
function unstageTile(id) {
  const t = tileOf(id);
  if (t) {
    if (t.classList.contains('spot')) unspot(t);
    t.classList.remove('staged');
    $('#liveGrid').appendChild(t);
    const sb = t.querySelector('.stagebtn');
    if (sb) { sb.textContent = '📺'; sb.title = 'Show in the big window'; }
    t.querySelector('video').play().catch(() => {});
  }
  if (stagedId === id) { stagedId = null; document.body.classList.remove('staged'); }
  updateGrid();
}
function setTileStatus(id, text, retry = false) {
  const t = tileOf(id);
  const el = t?.querySelector('.status');
  if (!el) return;
  el.textContent = text;
  el.classList.toggle('hidden', !text);
  el.onclick = retry ? () => { closePeer(keyOf(id, myId)); setTileStatus(id, 'Connecting…'); socket.emit('live:watch', { id }); } : null;
  el.style.cursor = retry ? 'pointer' : '';
}
function setTileStream(id, stream) {
  const v = tileOf(id)?.querySelector('video');
  if (!v) return;
  v.srcObject = stream;
  v.play().catch(() => {});
}
function removeTile(id) {
  const t = tileOf(id);
  if (t?.classList.contains('spot')) unspot(t);
  if (stagedId === id) { stagedId = null; document.body.classList.remove('staged'); }
  t?.remove();
  updateGrid();
}

// ---------- Spotlight: one camera big ----------
const isPhone = () => matchMedia('(max-width: 860px)').matches;
function toggleSpot(t) {
  const wasOn = t.classList.contains('spot');
  document.querySelectorAll('.tile.spot').forEach(unspot);
  if (wasOn) return;
  t.classList.add('spot');
  t.querySelector('.spotbtn').textContent = '✕';
  t.querySelector('.spotbtn').title = 'Make smaller';
  document.body.classList.add('spotlit');
  placeSpot(t);
}
function unspot(t) {
  t.classList.remove('spot');
  ['left', 'top', 'width', 'height'].forEach((k) => (t.style[k] = ''));
  t.querySelector('.spotbtn').textContent = '⤢';
  t.querySelector('.spotbtn').title = 'Make bigger';
  if (!document.querySelector('.tile.spot')) document.body.classList.remove('spotlit');
}
// On a computer the big camera sits over the video area; on a phone it fills the screen.
function placeSpot(t) {
  if (isPhone()) { ['left', 'top', 'width', 'height'].forEach((k) => (t.style[k] = '')); return; }
  const r = $('.screen').getBoundingClientRect();
  Object.assign(t.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
}
window.addEventListener('resize', () => { const t = document.querySelector('.tile.spot'); if (t) placeSpot(t); });
window.addEventListener('scroll', () => { const t = document.querySelector('.tile.spot'); if (t && !isPhone()) placeSpot(t); }, { passive: true });
function updateGrid() {
  const g = $('#liveGrid');
  g.classList.toggle('hidden', g.children.length === 0);
  g.classList.toggle('multi', g.children.length > 1);
}

socket.on('disconnect', () => toast('Disconnected — trying to reconnect…'));
socket.io.on('reconnect', () => location.reload());
