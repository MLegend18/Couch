// Couch video players: one YouTube-style interface over YouTube, Vimeo, Twitch and plain video files.
// Loaded before app.js. A video is identified by a key like "yt:ID", "vimeo:ID", "twv:ID", "twc:channel" or "file:https://…".

const PS = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 };
let playerReady = true; // the facade is always ready; each site's player queues work until it loads
let playerVolume = 100;

const scriptCache = {};
function loadScript(src) {
  scriptCache[src] ||= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.async = true;
    s.onload = res;
    s.onerror = () => { delete scriptCache[src]; rej(new Error(`Could not load ${src}`)); };
    document.head.appendChild(s);
  });
  return scriptCache[src];
}

// ---------- Turning a pasted link into a video key ----------
const BLOCKED_SITES = [
  [/netflix\./, 'Netflix'], [/hulu\./, 'Hulu'], [/disneyplus\./, 'Disney+'], [/(^|\.)max\.com$|hbomax\./, 'Max'],
  [/primevideo\.|amazon\./, 'Prime Video'], [/peacocktv\./, 'Peacock'], [/paramountplus\./, 'Paramount+'],
  [/tv\.apple\.com/, 'Apple TV'], [/crunchyroll\./, 'Crunchyroll'], [/tiktok\./, 'TikTok'], [/instagram\./, 'Instagram'],
  [/facebook\.|fb\.watch/, 'Facebook'], [/(^|\.)x\.com$|twitter\./, 'X'], [/snapchat\./, 'Snapchat'],
  [/spotify\./, 'Spotify'], [/kick\.com/, 'Kick'], [/tubitv\./, 'Tubi'], [/pluto\.tv/, 'Pluto TV'],
];
const SCREEN_SHARE_HINT = 'Use 🖥️ Share screen on a computer to show it to the room instead.';

function parseVideoLink(input) {
  const s = String(input || '').trim();
  if (!s) return { error: 'Paste a video link first' };
  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return { key: `yt:${s}` };
  let u;
  try { u = new URL(/^[a-z]+:\/\//i.test(s) ? s : `https://${s}`); } catch { return { error: "That doesn't look like a link" }; }
  const host = u.hostname.toLowerCase().replace(/^(www|m|mobile)\./, '');

  if (/(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/.test(host)) {
    const m = s.match(/(?:youtu\.be\/|v=|\/shorts\/|\/embed\/|\/live\/)([A-Za-z0-9_-]{11})/);
    return m ? { key: `yt:${m[1]}` } : { error: "Couldn't find a video in that YouTube link" };
  }
  if (/(^|\.)vimeo\.com$/.test(host)) {
    const m = u.pathname.match(/(?:\/video)?\/(\d+)(?:\/([a-f0-9]+))?/);
    if (!m) return { error: "Couldn't find a video in that Vimeo link" };
    const hash = m[2] || u.searchParams.get('h');
    return { key: `vimeo:${m[1]}${hash && /^[a-f0-9]{6,20}$/.test(hash) ? `/${hash}` : ''}` };
  }
  if (/(^|\.)twitch\.tv$/.test(host)) {
    if (host.startsWith('clips.') || u.pathname.includes('/clip/')) {
      return { error: "Twitch clips can't be synced. Paste a full Twitch video (VOD) link or a channel link instead." };
    }
    const vod = u.pathname.match(/\/videos\/(\d+)/);
    if (vod) return { key: `twv:${vod[1]}` };
    const ch = u.pathname.match(/^\/([A-Za-z0-9_]{3,25})\/?$/);
    if (ch) return { key: `twc:${ch[1].toLowerCase()}` };
    return { error: "Couldn't find a video or channel in that Twitch link" };
  }
  if (host === 'drive.google.com') {
    const id = u.pathname.match(/\/file\/d\/([A-Za-z0-9_-]+)/)?.[1] || u.searchParams.get('id');
    if (!id) return { error: "Couldn't find a file in that Google Drive link" };
    return { key: `file:https://drive.google.com/uc?export=download&id=${id}` };
  }
  if (/(^|\.)dropbox\.com$/.test(host)) {
    u.searchParams.delete('dl');
    u.searchParams.set('raw', '1');
    return { key: `file:${u.toString()}` };
  }
  const blocked = BLOCKED_SITES.find(([re]) => re.test(host));
  if (blocked) return { error: `${blocked[1]} doesn't let other websites play its videos, so it can't be synced. ${SCREEN_SHARE_HINT}` };
  if (u.protocol !== 'https:') return { error: 'That link needs to start with https://' };
  // Anything else: try it as a direct video file (.mp4, .webm, .mov, .m3u8, or a CDN link).
  return { key: `file:${u.toString()}` };
}

// ---------- One adapter per kind of player ----------
// Each adapter: load(ref, kind, startTime, play), play(), pause(), seek(t), time(), duration(),
// setMuted(bool), muted(), setVolume(0-100), live(), destroy(), and a `state` getter (PS values).

function makeYouTube(host, emit) {
  const el = document.createElement('div');
  host.appendChild(el);
  let p = null, ready = false, pending = null, dead = false;
  const ytLoaded = new Promise((res) => {
    if (window.YT?.Player) return res();
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { prev?.(); res(); };
    loadScript('https://www.youtube.com/iframe_api').catch(() => showVideoError('load'));
  });
  ytLoaded.then(() => {
    if (dead) return;
    p = new YT.Player(el, {
      host: 'https://www.youtube.com',
      // controls: 0 hides YouTube's own controls; Couch draws its own and blocks clicks that would open youtube.com.
      playerVars: { rel: 0, playsinline: 1, modestbranding: 1, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3, origin: location.origin },
      events: {
        onReady: () => {
          ready = true;
          p.setVolume(playerVolume);
          if (pending) { const a = pending; pending = null; doLoad(...a); }
        },
        onStateChange: (e) => emit(e.data),
        onError: (e) => showVideoError(e.data),
      },
    });
  });
  const doLoad = (id, t, play) => (play ? p.loadVideoById(id, t) : p.cueVideoById(id, t));
  return {
    group: 'yt',
    get state() { return ready ? p.getPlayerState() : PS.UNSTARTED; },
    load(id, _kind, t, play) { if (ready) doLoad(id, t, play); else pending = [id, t, play]; },
    play() { if (ready) p.playVideo(); },
    pause() { if (ready) p.pauseVideo(); },
    seek(t) { if (ready) p.seekTo(t, true); },
    time() { return ready ? p.getCurrentTime() || 0 : 0; },
    duration() { return ready ? p.getDuration() || 0 : 0; },
    setMuted(m) { if (ready) (m ? p.mute() : p.unMute()); },
    muted() { return ready ? p.isMuted() : false; },
    setVolume(v) { if (ready) p.setVolume(v); },
    live() { return false; },
    destroy() { dead = true; try { p?.destroy(); } catch {} el.remove(); },
  };
}

function makeFile(host, emit) {
  const v = document.createElement('video');
  v.playsInline = true;
  v.setAttribute('playsinline', '');
  v.preload = 'auto';
  v.volume = playerVolume / 100;
  host.appendChild(v);
  let hls = null;
  let state = PS.UNSTARTED;
  let src = '';
  const set = (s) => { if (state !== s) { state = s; emit(s); } };
  v.addEventListener('playing', () => set(PS.PLAYING));
  v.addEventListener('pause', () => { if (!v.ended) set(PS.PAUSED); });
  v.addEventListener('waiting', () => { if (!v.paused) set(PS.BUFFERING); });
  v.addEventListener('ended', () => set(PS.ENDED));
  v.addEventListener('error', () => { if (v.getAttribute('src')) showVideoError(src.includes('drive.google.com') ? 'drive' : 'file'); });
  return {
    group: 'file',
    get state() { return state; },
    load(url, _kind, t, play) {
      hls?.destroy(); hls = null;
      state = PS.UNSTARTED;
      src = url;
      v.addEventListener('loadedmetadata', () => {
        try { if (t > 0 && Number.isFinite(v.duration)) v.currentTime = t; } catch {}
        if (play) v.play().catch(() => {}); else set(PS.CUED);
      }, { once: true });
      const isHls = /\.m3u8(\?|$)/i.test(url);
      if (isHls && !v.canPlayType('application/vnd.apple.mpegurl')) {
        v.removeAttribute('src');
        loadScript('https://cdn.jsdelivr.net/npm/hls.js@1/dist/hls.min.js').then(() => {
          if (!window.Hls?.isSupported()) return showVideoError('file');
          hls = new Hls();
          hls.on(Hls.Events.ERROR, (_e, d) => { if (d.fatal) showVideoError('file'); });
          hls.loadSource(url);
          hls.attachMedia(v);
        }).catch(() => showVideoError('file'));
      } else {
        v.src = url;
      }
    },
    play() { v.play().catch(() => {}); },
    pause() { v.pause(); },
    seek(t) { try { v.currentTime = t; } catch {} },
    time() { return v.currentTime || 0; },
    duration() { return Number.isFinite(v.duration) ? v.duration : 0; },
    setMuted(m) { v.muted = m; },
    muted() { return v.muted; },
    setVolume(x) { v.volume = Math.max(0, Math.min(1, x / 100)); },
    live() { return v.duration === Infinity; },
    destroy() { hls?.destroy(); v.pause(); v.removeAttribute('src'); v.load(); v.remove(); },
  };
}

function makeVimeo(host, emit) {
  const el = document.createElement('div');
  host.appendChild(el);
  let p = null, ready = null, state = PS.UNSTARTED, cur = 0, dur = 0, isMuted = false, gen = 0;
  const set = (s) => { if (state !== s) { state = s; emit(s); } };
  const whenReady = (fn) => ready?.then(() => p && fn(p)).catch(() => {});
  return {
    group: 'vimeo',
    get state() { return state; },
    load(ref, _kind, t, play) {
      const my = ++gen;
      try { p?.destroy(); } catch {}
      el.innerHTML = '';
      state = PS.UNSTARTED; cur = t; dur = 0;
      const [id, hash] = ref.split('/');
      ready = loadScript('https://player.vimeo.com/api/player.js').then(() => {
        if (my !== gen) return;
        p = new Vimeo.Player(el, {
          url: `https://vimeo.com/${id}${hash ? `/${hash}` : ''}`,
          controls: false, playsinline: true, autoplay: false, dnt: true, title: false, byline: false, portrait: false,
        });
        p.on('play', () => set(PS.PLAYING));
        p.on('playing', () => set(PS.PLAYING));
        p.on('pause', () => set(PS.PAUSED));
        p.on('ended', () => set(PS.ENDED));
        p.on('bufferstart', () => set(PS.BUFFERING));
        p.on('bufferend', () => { if (state === PS.BUFFERING) set(PS.PLAYING); });
        p.on('timeupdate', (d) => { cur = d.seconds; dur = d.duration || dur; });
        p.on('error', () => showVideoError('vimeo'));
        return p.ready();
      }).then(() => {
        if (my !== gen || !p) return;
        p.getDuration().then((d) => (dur = d)).catch(() => {});
        p.setVolume(playerVolume / 100).catch(() => {});
        return (t > 0 ? p.setCurrentTime(t) : Promise.resolve()).catch(() => {}).then(() => {
          if (play) p.play().catch(() => {}); else set(PS.CUED);
        });
      }).catch(() => showVideoError('vimeo'));
    },
    play() { whenReady((x) => x.play().catch(() => {})); },
    pause() { whenReady((x) => x.pause().catch(() => {})); },
    seek(t) { cur = t; whenReady((x) => x.setCurrentTime(t).catch(() => {})); },
    time() { return cur; },
    duration() { return dur; },
    setMuted(m) { isMuted = m; whenReady((x) => x.setMuted(m).catch(() => {})); },
    muted() { return isMuted; },
    setVolume(v) { whenReady((x) => x.setVolume(v / 100).catch(() => {})); },
    live() { return false; },
    destroy() { gen++; try { p?.destroy(); } catch {} el.remove(); },
  };
}

let twitchCount = 0;
function makeTwitch(host, emit) {
  const el = document.createElement('div');
  el.id = `twitch-${++twitchCount}`;
  host.appendChild(el);
  let p = null, state = PS.UNSTARTED, isLive = false, gen = 0;
  const set = (s) => { if (state !== s) { state = s; emit(s); } };
  const hms = (t) => `${Math.floor(t / 3600)}h${Math.floor((t % 3600) / 60)}m${Math.floor(t % 60)}s`;
  return {
    group: 'twitch',
    get state() { return state; },
    load(ref, kind, t, play) {
      const my = ++gen;
      el.innerHTML = '';
      p = null; state = PS.UNSTARTED;
      isLive = kind === 'twc';
      loadScript('https://player.twitch.tv/js/embed/v1.js').then(() => {
        if (my !== gen) return;
        const opts = { width: '100%', height: '100%', parent: [location.hostname], autoplay: play, muted: false };
        if (isLive) opts.channel = ref;
        else { opts.video = `v${ref}`; if (t > 1) opts.time = hms(t); }
        p = new Twitch.Player(el.id, opts);
        p.addEventListener(Twitch.Player.READY, () => { p.setVolume(playerVolume / 100); if (!play) set(PS.CUED); });
        p.addEventListener(Twitch.Player.PLAY, () => set(PS.PLAYING));
        p.addEventListener(Twitch.Player.PLAYING, () => set(PS.PLAYING));
        p.addEventListener(Twitch.Player.PAUSE, () => set(PS.PAUSED));
        p.addEventListener(Twitch.Player.ENDED, () => set(PS.ENDED));
        if (Twitch.Player.OFFLINE) p.addEventListener(Twitch.Player.OFFLINE, () => showVideoError('offline'));
      }).catch(() => showVideoError('twitch'));
    },
    play() { p?.play(); },
    pause() { p?.pause(); },
    seek(t) { if (!isLive) p?.seek(t); },
    time() { return p?.getCurrentTime?.() || 0; },
    duration() { return isLive ? 0 : p?.getDuration?.() || 0; },
    setMuted(m) { p?.setMuted(m); },
    muted() { return !!p?.getMuted?.(); },
    setVolume(v) { p?.setVolume(v / 100); },
    live() { return isLive; },
    destroy() { gen++; el.remove(); },
  };
}

const ADAPTERS = { yt: makeYouTube, file: makeFile, vimeo: makeVimeo, twv: makeTwitch, twc: makeTwitch };
const GROUP = { yt: 'yt', file: 'file', vimeo: 'vimeo', twv: 'twitch', twc: 'twitch' };

// ---------- The facade the rest of the app talks to (same method names as YouTube's API) ----------
const player = (() => {
  let a = null;
  let key = null;
  const emit = (s) => onStateChange({ data: s }); // handler lives in app.js
  function load(k, t, play) {
    const i = k.indexOf(':');
    const kind = k.slice(0, i);
    const ref = k.slice(i + 1);
    if (!ADAPTERS[kind]) return showVideoError('unsupported');
    if (!a || a.group !== GROUP[kind]) {
      a?.destroy();
      a = ADAPTERS[kind](document.getElementById('player'), emit);
    }
    key = k;
    a.load(ref, kind, t || 0, play);
  }
  return {
    loadVideoById: (k, t) => load(k, t, true),
    cueVideoById: (k, t) => load(k, t, false),
    getVideoData: () => ({ video_id: key }),
    getPlayerState: () => (a ? a.state : PS.UNSTARTED),
    playVideo: () => a?.play(),
    pauseVideo: () => a?.pause(),
    seekTo: (t) => a?.seek(t),
    getCurrentTime: () => a?.time() || 0,
    getDuration: () => a?.duration() || 0,
    mute: () => a?.setMuted(true),
    unMute: () => a?.setMuted(false),
    isMuted: () => !!a?.muted(),
    setVolume: (v) => { playerVolume = v; a?.setVolume(v); },
    isLive: () => !!a?.live(),
  };
})();
