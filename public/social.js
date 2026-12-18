// Couch social actions: click a name → pie to the face, gifts, awards. Loaded after features.js.

let ACTIONS = { actions: [], awards: [], gifts: [] };
let people = []; // latest roster [{id, name, live}]
const shelves = new Map(); // name -> [{emoji, label, award, count}]
let actTarget = null; // {id, name}

fetch('/actions.json').then((r) => r.json()).then((a) => { ACTIONS = a; buildActionSheet(); }).catch(() => {});

socket.on('roster', (list) => { people = list; });

// ---------- Opening the menu ----------
function openActions(id, name) {
  const p = people.find((x) => x.id === id);
  if (!p) return toast(`${name} isn't in the room anymore`);
  actTarget = { id: p.id, name: p.name };
  $('#actName').textContent = p.id === myId ? `${p.name} (you)` : p.name;
  renderShelf();
  openSheet('actSheet');
}

function renderShelf() {
  const box = $('#actShelf');
  box.innerHTML = '';
  const items = shelves.get(actTarget?.name) || [];
  if (!items.length) {
    box.innerHTML = '<span class="fine">Nothing on their shelf yet.</span>';
    return;
  }
  [...items].sort((a, b) => Number(b.award) - Number(a.award) || b.count - a.count).forEach((it) => {
    const chip = document.createElement('span');
    chip.className = `shelf-item${it.award ? ' award' : ''}`;
    chip.textContent = `${it.emoji}${it.award ? ` ${it.label}` : ''}${it.count > 1 ? ` ×${it.count}` : ''}`;
    box.appendChild(chip);
  });
}

function buildActionSheet() {
  const grid = (sel, list, kind) => {
    const box = $(sel);
    box.innerHTML = '';
    list.forEach((a) => {
      const b = document.createElement('button');
      b.className = `act-btn${kind === 'award' ? ' award' : ''}`;
      const e = document.createElement('b'); e.textContent = a.emoji;
      const l = document.createElement('span'); l.textContent = a.label;
      b.append(e, l);
      b.onclick = () => doAct(a.id);
      box.appendChild(b);
    });
  };
  grid('#actActions', ACTIONS.actions || [], 'action');
  grid('#actAwards', ACTIONS.awards || [], 'award');
  $('#actAwardsWrap').classList.toggle('hidden', !(ACTIONS.awards || []).length);
  const gifts = $('#actGifts');
  gifts.innerHTML = '';
  (ACTIONS.gifts || []).forEach((g) => {
    const b = document.createElement('button');
    b.className = 'gift-btn'; b.textContent = g; b.title = `Send ${g}`;
    b.onclick = () => sendGift(g);
    gifts.appendChild(b);
  });
  const more = document.createElement('button');
  more.className = 'gift-btn more'; more.textContent = '＋'; more.title = 'Pick any emoji';
  more.onclick = () => {
    emojiMode = 'gift';
    $('#emojiTitle').textContent = `Send ${actTarget?.name || ''} an emoji`;
    openSheet('emojiSheet');
  };
  gifts.appendChild(more);
}

function doAct(action) {
  if (!actTarget) return;
  socket.emit('act', { to: actTarget.id, action });
  closeSheets();
}
function sendGift(emoji) {
  if (!actTarget) return;
  socket.emit('act', { to: actTarget.id, action: 'gift', emoji });
  closeSheets();
}

// ---------- When an action happens ----------
socket.on('act', (m) => {
  if (m.shelf) shelves.set(m.toName, m.shelf);
  actBanner(m);
  if (m.toId === myId) playEffect(m);
  else miniEffect(m);
});

function onJoinedSocial(res) {
  Object.entries(res.shelves || {}).forEach(([n, list]) => shelves.set(n, list));
}

function actBanner(m) {
  const el = document.createElement('div');
  el.className = 'banner act';
  const icon = document.createElement('span'); icon.className = 'big'; icon.textContent = m.emoji;
  el.append(icon, document.createTextNode(m.toId === myId ? m.text.replace(new RegExp(`${escapeRe(m.toName)}(?!.*${escapeRe(m.toName)})`), 'you') : m.text));
  const box = $('#banners');
  box.appendChild(el);
  while (box.children.length > 3) box.firstChild.remove();
  setTimeout(() => el.remove(), 4100);
}
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Everyone else sees the emoji fly up over the video.
function miniEffect(m) {
  const f = document.createElement('div');
  f.className = 'floater';
  f.style.left = `${30 + Math.random() * 40}%`;
  f.textContent = m.emoji;
  const s = document.createElement('small'); s.textContent = `→ ${m.toName}`; f.appendChild(s);
  $('#floaters').appendChild(f);
  setTimeout(() => f.remove(), 2700);
}

// ---------- Full-screen effects for the person it's aimed at ----------
const fx = () => $('#fx');
function fxEl(cls, text) {
  const d = document.createElement('div');
  d.className = cls;
  if (text != null) d.textContent = text;
  fx().appendChild(d);
  return d;
}
function bigEmoji(emoji, caption, cls = 'fx-big') {
  const d = fxEl(cls);
  const e = document.createElement('b'); e.textContent = emoji;
  d.appendChild(e);
  if (caption) { const c = document.createElement('small'); c.textContent = caption; d.appendChild(c); }
  setTimeout(() => d.remove(), 2600);
}

function playEffect(m) {
  const from = `from ${m.from}`;
  switch (m.effect) {
    case 'splat': {
      const d = fxEl('fx-splat');
      d.style.setProperty('--c', m.color || '#fff1cf');
      for (let i = 0; i < 9; i++) {
        const b = document.createElement('i');
        const size = 18 + Math.random() * 34;
        b.style.cssText = `left:${Math.random() * 85}%;top:${Math.random() * 75}%;width:${size}vmin;height:${size * (0.7 + Math.random() * 0.5)}vmin;animation-delay:${Math.random() * 0.12}s`;
        d.appendChild(b);
      }
      const e = document.createElement('b'); e.className = 'fx-hit'; e.textContent = m.emoji; d.appendChild(e);
      setTimeout(() => d.remove(), 3400);
      break;
    }
    case 'shake':
      document.body.classList.remove('fx-shake'); void document.body.offsetWidth;
      document.body.classList.add('fx-shake');
      setTimeout(() => document.body.classList.remove('fx-shake'), 700);
      bigEmoji(m.emoji, from);
      break;
    case 'hearts':
      bigEmoji(m.emoji, from);
      for (let i = 0; i < 16; i++) rise('❤️', i * 70);
      break;
    case 'rain':
      for (let i = 0; i < 30; i++) fall(m.emoji, i * 60);
      bigEmoji(m.emoji, from);
      break;
    case 'spin':
      bigEmoji(m.emoji, from, 'fx-big spin');
      break;
    case 'award': {
      const d = fxEl('fx-award');
      const e = document.createElement('b'); e.textContent = m.emoji;
      const k = document.createElement('em'); k.textContent = '🏆 AWARD';
      const t = document.createElement('strong'); t.textContent = m.label;
      const f = document.createElement('small'); f.textContent = from;
      d.append(k, e, t, f);
      for (let i = 0; i < 40; i++) confetti(i * 25);
      setTimeout(() => d.remove(), 4200);
      break;
    }
    default: // pop, gift
      bigEmoji(m.emoji, m.kind === 'gift' ? `a gift ${from}` : from);
  }
}
function rise(emoji, delay) {
  setTimeout(() => {
    const d = fxEl('fx-rise', emoji);
    d.style.left = `${Math.random() * 95}%`;
    d.style.fontSize = `${24 + Math.random() * 30}px`;
    setTimeout(() => d.remove(), 2600);
  }, delay);
}
function fall(emoji, delay) {
  setTimeout(() => {
    const d = fxEl('fx-fall', emoji);
    d.style.left = `${Math.random() * 97}%`;
    d.style.fontSize = `${20 + Math.random() * 22}px`;
    d.style.animationDuration = `${1.4 + Math.random() * 1.2}s`;
    setTimeout(() => d.remove(), 2800);
  }, delay);
}
function confetti(delay) {
  setTimeout(() => {
    const d = fxEl('fx-confetti');
    d.style.left = `${Math.random() * 100}%`;
    d.style.background = ['#ffcf3d', '#ff4d8d', '#3dc1ff', '#9dff3d', '#b26bff', '#ff6b3d'][Math.floor(Math.random() * 6)];
    d.style.animationDuration = `${1.6 + Math.random() * 1.4}s`;
    d.style.transform = `rotate(${Math.random() * 360}deg)`;
    setTimeout(() => d.remove(), 3200);
  }, delay);
}
