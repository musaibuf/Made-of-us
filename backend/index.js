// MADE OF US: single-file backend (Express + Socket.io + optional Postgres)
// Env: PORT, ADMIN_PASSWORD, DATABASE_URL, DATABASE_SSL, FRONTEND_ORIGIN

const http = require('http');
const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const { Server } = require('socket.io');
const { Pool } = require('pg');

// ============================== config ==============================
// Default settings. Everything here is editable from the facilitator console
// and persisted, so nothing about headcount or theme is hard coded.

const TEAM_COLOURS = [
  { name: 'Red', hex: '#D32F2F' },
  { name: 'Orange', hex: '#EF6C00' },
  { name: 'Lime', hex: '#7CB342' },
  { name: 'Green', hex: '#2E7D32' },
  { name: 'Teal', hex: '#00897B' },
  { name: 'Cyan', hex: '#0097A7' },
  { name: 'Sky', hex: '#039BE5' },
  { name: 'Royal', hex: '#1E56C8' },
  { name: 'Indigo', hex: '#3949AB' },
  { name: 'Violet', hex: '#7E57C2' },
  { name: 'Purple', hex: '#8E24AA' },
  { name: 'Magenta', hex: '#C2185B' },
  { name: 'Pink', hex: '#EC407A' },
  { name: 'Maroon', hex: '#880E4F' },
  { name: 'Brown', hex: '#6D4C41' },
  { name: 'Olive', hex: '#827717' },
  { name: 'Navy', hex: '#1A237E' },
  { name: 'Slate', hex: '#546E7A' },
  { name: 'Charcoal', hex: '#263238' },
  { name: 'Coral', hex: '#F4511E' },
];

// 48 symbols so that 15 teams x 48 still covers 720 people.
// Keys must match frontend/src/components/beaconSymbols.js
const BEACON_SYMBOLS = [
  'star', 'moon', 'sun', 'heart', 'diamond', 'triangle', 'circle', 'square',
  'cloud', 'bolt', 'leaf', 'flower', 'anchor', 'feather', 'key', 'crown',
  'flame', 'droplet', 'snowflake', 'music', 'bell', 'umbrella', 'rocket', 'compass',
  'globe', 'shield', 'bird', 'fish', 'mountain', 'tree', 'sprout', 'waves',
  'plane', 'car', 'bike', 'boat', 'trophy', 'gift', 'camera', 'bulb',
  'puzzle', 'cat', 'dog', 'rabbit', 'turtle', 'apple', 'cherry', 'cup',
];

const DEFAULT_SETTINGS = {
  eventName: 'MADE OF US',
  eventSubtitle: 'HOH Learning Fair 2027',
  joinUrl: '', // blank = use the frontend origin
  teamCount: 20,
  consentDeletionDays: 7,
  phoneTheme: 'dark', // dark | light
  // Profile questions drive team formation. key must be unique and stable.
  profileQuestions: [
    {
      key: 'function',
      label: 'Which function are you in?',
      weight: 3,
      options: [
        'Sales and Marketing', 'Finance', 'HR and Admin', 'Operations',
        'Manufacturing and Plant', 'Supply Chain', 'IT and Digital',
        'Engineering', 'Customer Service', 'Legal and Compliance', 'Other',
      ],
    },
    {
      key: 'grade',
      label: 'Which grade band are you in?',
      weight: 2,
      options: ['Officer or Executive', 'Assistant Manager', 'Manager', 'Senior Manager', 'GM and above'],
    },
    {
      key: 'tenure',
      label: 'How long have you been at HOH?',
      weight: 1,
      options: ['Less than 1 year', '1 to 3 years', '3 to 5 years', '5 to 10 years', 'More than 10 years'],
    },
    {
      key: 'location',
      label: 'Where are you based?',
      weight: 2,
      options: ['Karachi', 'Lahore', 'Islamabad', 'Other'],
    },
    {
      key: 'gender',
      label: 'Gender',
      weight: 2,
      options: ['Female', 'Male', 'Prefer not to say'],
    },
  ],
};

const DEFAULT_EVENT = {
  joinOpen: false,
  stage: 'join', // join | formation | level1 | roundA | roundB | final | manifesto | launch
};

// ============================== store ==============================
// In-memory state with write-through persistence to Postgres.
// Without DATABASE_URL it runs memory-only (dev).

const clone = (o) => JSON.parse(JSON.stringify(o));

class Store {
  constructor() {
    this.participants = new Map(); // id -> participant
    this.byToken = new Map(); // token -> id
    this.byCode = new Map(); // shortCode -> id
    this.selfies = new Map(); // id -> Buffer (jpeg)
    this.settings = clone(DEFAULT_SETTINGS);
    this.event = clone(DEFAULT_EVENT);
    this.pool = null;
    this.chains = new Map(); // per-key promise chain keeps writes in order
  }

  async init() {
    const url = process.env.DATABASE_URL;
    if (!url) {
      console.warn('[store] DATABASE_URL not set. Running memory-only. Data is lost on restart.');
      return;
    }
    this.pool = new Pool({
      connectionString: url,
      ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : false,
      max: 10,
    });
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS mou_participants (
        id uuid PRIMARY KEY,
        data jsonb NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS mou_selfies (
        participant_id uuid PRIMARY KEY,
        image bytea NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS mou_kv (
        key text PRIMARY KEY,
        value jsonb NOT NULL
      );
    `);
    await this.load();
  }

  async load() {
    const kv = await this.pool.query('SELECT key, value FROM mou_kv');
    for (const row of kv.rows) {
      if (row.key === 'settings') this.settings = { ...clone(DEFAULT_SETTINGS), ...row.value };
      if (row.key === 'event') this.event = { ...clone(DEFAULT_EVENT), ...row.value };
    }
    const ps = await this.pool.query('SELECT data FROM mou_participants');
    for (const row of ps.rows) this.index(row.data);
    const ss = await this.pool.query('SELECT participant_id, image FROM mou_selfies');
    for (const row of ss.rows) this.selfies.set(row.participant_id, row.image);
    console.log(`[store] loaded ${this.participants.size} participants, ${this.selfies.size} selfies`);
  }

  index(p) {
    this.participants.set(p.id, p);
    this.byToken.set(p.token, p.id);
    this.byCode.set(p.shortCode, p.id);
  }

  // ---------- persistence ----------
  queue(key, fn) {
    if (!this.pool) return Promise.resolve();
    const prev = this.chains.get(key) || Promise.resolve();
    const next = prev
      .then(fn)
      .catch((err) => console.error(`[store] write failed for ${key}:`, err.message));
    this.chains.set(key, next);
    next.finally(() => {
      if (this.chains.get(key) === next) this.chains.delete(key);
    });
    return next;
  }

  persistParticipant(p) {
    return this.queue(`p:${p.id}`, () =>
      this.pool.query(
        `INSERT INTO mou_participants (id, data, updated_at) VALUES ($1, $2, now())
         ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
        [p.id, p]
      )
    );
  }

  persistKv(key, value) {
    return this.queue(`kv:${key}`, () =>
      this.pool.query(
        `INSERT INTO mou_kv (key, value) VALUES ($1, $2)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
        [key, value]
      )
    );
  }

  // ---------- participants ----------
  newShortCode() {
    for (let i = 0; i < 20000; i++) {
      const code = String(1000 + crypto.randomInt(9000));
      if (!this.byCode.has(code)) return code;
    }
    throw new Error('short codes exhausted');
  }

  createParticipant({ name, profile }) {
    const p = {
      id: crypto.randomUUID(),
      token: crypto.randomBytes(18).toString('base64url'),
      shortCode: this.newShortCode(),
      name,
      profile,
      photoChoice: null, // null | 'selfie' | 'initials'
      hasSelfie: false,
      hidden: false,
      teamId: null,
      beacon: null, // { colour, hex, symbol, teamNumber } once teams form
      status: 'joined',
      progressEvents: [],
      joinedAt: new Date().toISOString(),
    };
    this.index(p);
    this.persistParticipant(p);
    return p;
  }

  getByToken(token) {
    const id = token && this.byToken.get(token);
    return id ? this.participants.get(id) : null;
  }

  update(p, patch) {
    Object.assign(p, patch);
    this.persistParticipant(p);
    return p;
  }

  setSelfie(p, buffer) {
    this.selfies.set(p.id, buffer);
    this.update(p, { photoChoice: 'selfie', hasSelfie: true });
    this.queue(`s:${p.id}`, () =>
      this.pool.query(
        `INSERT INTO mou_selfies (participant_id, image) VALUES ($1, $2)
         ON CONFLICT (participant_id) DO UPDATE SET image = EXCLUDED.image, created_at = now()`,
        [p.id, buffer]
      )
    );
  }

  removeParticipant(id) {
    const p = this.participants.get(id);
    if (!p) return false;
    this.participants.delete(id);
    this.byToken.delete(p.token);
    this.byCode.delete(p.shortCode);
    this.selfies.delete(id);
    this.queue(`p:${id}`, async () => {
      await this.pool.query('DELETE FROM mou_selfies WHERE participant_id = $1', [id]);
      await this.pool.query('DELETE FROM mou_participants WHERE id = $1', [id]);
    });
    return true;
  }

  async purgeSelfies() {
    this.selfies.clear();
    for (const p of this.participants.values()) {
      if (p.hasSelfie) this.update(p, { hasSelfie: false });
    }
    await this.queue('purge', () => this.pool.query('DELETE FROM mou_selfies'));
  }

  async reset() {
    this.participants.clear();
    this.byToken.clear();
    this.byCode.clear();
    this.selfies.clear();
    this.event = clone(DEFAULT_EVENT);
    await this.queue('reset', async () => {
      await this.pool.query('DELETE FROM mou_selfies');
      await this.pool.query('DELETE FROM mou_participants');
    });
    this.persistKv('event', this.event);
  }

  // ---------- settings and event ----------
  setSettings(next) {
    this.settings = { ...this.settings, ...next };
    this.persistKv('settings', this.settings);
  }

  setEvent(patch) {
    this.event = { ...this.event, ...patch };
    this.persistKv('event', this.event);
  }

  // ---------- views ----------
  meView(p) {
    return {
      id: p.id,
      shortCode: p.shortCode,
      name: p.name,
      profile: p.profile,
      photoChoice: p.photoChoice,
      hasSelfie: p.hasSelfie,
      teamId: p.teamId,
      beacon: p.beacon,
      status: p.status,
    };
  }

  adminView(p) {
    return { ...this.meView(p), hidden: p.hidden, joinedAt: p.joinedAt };
  }

  publicConfig() {
    const s = this.settings;
    return {
      eventName: s.eventName,
      eventSubtitle: s.eventSubtitle,
      joinUrl: s.joinUrl,
      consentDeletionDays: s.consentDeletionDays,
      phoneTheme: s.phoneTheme || 'dark',
      profileQuestions: s.profileQuestions.map(({ key, label, options }) => ({ key, label, options })),
      event: this.event,
    };
  }

  stats() {
    let selfies = 0;
    let initials = 0;
    let pendingPhoto = 0;
    const breakdown = {};
    for (const q of this.settings.profileQuestions) breakdown[q.key] = {};
    for (const p of this.participants.values()) {
      if (p.photoChoice === 'selfie') selfies++;
      else if (p.photoChoice === 'initials') initials++;
      else pendingPhoto++;
      for (const q of this.settings.profileQuestions) {
        const v = p.profile?.[q.key];
        if (v) breakdown[q.key][v] = (breakdown[q.key][v] || 0) + 1;
      }
    }
    return {
      joined: this.participants.size,
      selfies,
      initials,
      pendingPhoto,
      breakdown,
      event: this.event,
    };
  }
}

const store = new Store();

// ============================== server ==============================
const PORT = process.env.PORT || 4000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'carnelian';
const ORIGINS = (process.env.FRONTEND_ORIGIN || '*')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const corsOrigin = ORIGINS.includes('*') ? true : ORIGINS;
const MAX_SELFIE_BYTES = 200 * 1024;

const app = express();
app.use(cors({ origin: corsOrigin }));
app.use(express.json({ limit: '400kb' }));

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: corsOrigin },
  pingInterval: 20000,
  pingTimeout: 25000,
  maxHttpBufferSize: 1e6,
});

// ---------- helpers ----------
const bearer = (req) => (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();

function requireParticipant(req, res, next) {
  const p = store.getByToken(bearer(req));
  if (!p) return res.status(401).json({ error: 'unknown_participant' });
  req.participant = p;
  next();
}

function requireAdmin(req, res, next) {
  if (req.headers['x-admin-password'] !== ADMIN_PASSWORD) {
    return res.status(401).json({ error: 'bad_password' });
  }
  next();
}

const cleanName = (s) =>
  String(s || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);

// ---------- broadcasting ----------
function pushMe(p) {
  io.to(`p:${p.id}`).emit('me', store.meView(p));
}

function pushEvent() {
  io.emit('event', store.event);
}

let statsTimer = null;
function pushStats() {
  if (statsTimer) return;
  statsTimer = setTimeout(() => {
    statsTimer = null;
    io.to('display').to('admin').emit('stats', store.stats());
  }, 400);
}

// What the LED needs per person: name, photo state and an answer vector
// (option indexes only) used to draw links between similar people.
function displayView(p) {
  return {
    id: p.id,
    name: p.name,
    hasSelfie: !!p.hasSelfie && !p.hidden,
    photoChoice: p.photoChoice,
    vector: store.settings.profileQuestions.map((q) => q.options.indexOf(p.profile?.[q.key])),
    joinedAt: p.joinedAt,
  };
}

function pushJoinDot(p) {
  io.to('display').emit('joined', displayView(p));
}

function pushNode(p) {
  io.to('display').emit('node', displayView(p));
}

function pushAllNodes() {
  io.to('display').emit('nodes', [...store.participants.values()].map(displayView));
}

// ---------- public ----------
app.get('/health', (req, res) => res.json({ ok: true, participants: store.participants.size }));

app.get('/api/config', (req, res) => res.json(store.publicConfig()));

app.post('/api/join', (req, res) => {
  if (!store.event.joinOpen) return res.status(403).json({ error: 'join_closed' });
  const name = cleanName(req.body?.name);
  if (name.length < 2) return res.status(400).json({ error: 'name_required' });

  const answers = req.body?.profile || {};
  const profile = {};
  for (const q of store.settings.profileQuestions) {
    const v = answers[q.key];
    if (!q.options.includes(v)) return res.status(400).json({ error: 'profile_incomplete', key: q.key });
    profile[q.key] = v;
  }

  const p = store.createParticipant({ name, profile });
  pushStats();
  pushJoinDot(p);
  res.json({ token: p.token, me: store.meView(p) });
});

app.get('/api/me', requireParticipant, (req, res) => res.json({ me: store.meView(req.participant) }));

app.post('/api/me/selfie', requireParticipant, (req, res) => {
  const p = req.participant;
  const dataUrl = String(req.body?.image || '');
  const m = dataUrl.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return res.status(400).json({ error: 'bad_image' });
  const buf = Buffer.from(m[1], 'base64');
  if (buf.length < 500 || buf.length > MAX_SELFIE_BYTES) return res.status(400).json({ error: 'bad_image_size' });
  // JPEG magic bytes
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return res.status(400).json({ error: 'bad_image' });
  store.setSelfie(p, buf);
  pushMe(p);
  pushNode(p);
  pushStats();
  res.json({ me: store.meView(p) });
});

app.post('/api/me/initials', requireParticipant, (req, res) => {
  const p = req.participant;
  store.selfies.delete(p.id);
  store.update(p, { photoChoice: 'initials', hasSelfie: false });
  pushMe(p);
  pushNode(p);
  pushStats();
  res.json({ me: store.meView(p) });
});

// Selfies are served to the LED and console only by unguessable participant id.
app.get('/api/selfie/:id', (req, res) => {
  const p = store.participants.get(req.params.id);
  const img = store.selfies.get(req.params.id);
  if (!p || !img || p.hidden) return res.status(404).end();
  res.set('Content-Type', 'image/jpeg');
  res.set('Cache-Control', 'private, max-age=600');
  res.send(img);
});

// ---------- admin ----------
app.post('/api/admin/login', requireAdmin, (req, res) => res.json({ ok: true }));

app.get('/api/admin/state', requireAdmin, (req, res) => {
  res.json({
    settings: store.settings,
    event: store.event,
    stats: store.stats(),
    teamColours: TEAM_COLOURS,
    beaconSymbols: BEACON_SYMBOLS,
  });
});

app.get('/api/admin/participants', requireAdmin, (req, res) => {
  const list = [...store.participants.values()]
    .sort((a, b) => (a.joinedAt < b.joinedAt ? 1 : -1))
    .map((p) => store.adminView(p));
  res.json({ participants: list });
});

app.post('/api/admin/event', requireAdmin, (req, res) => {
  const patch = {};
  if (typeof req.body?.joinOpen === 'boolean') patch.joinOpen = req.body.joinOpen;
  store.setEvent(patch);
  pushEvent();
  pushStats();
  res.json({ event: store.event });
});

app.post('/api/admin/settings', requireAdmin, (req, res) => {
  const b = req.body || {};
  const next = {};
  if (typeof b.eventName === 'string') next.eventName = b.eventName.slice(0, 60);
  if (typeof b.eventSubtitle === 'string') next.eventSubtitle = b.eventSubtitle.slice(0, 80);
  if (typeof b.joinUrl === 'string') next.joinUrl = b.joinUrl.trim();
  if (Number.isInteger(b.teamCount) && b.teamCount >= 2 && b.teamCount <= 20) next.teamCount = b.teamCount;
  if (Number.isInteger(b.consentDeletionDays) && b.consentDeletionDays >= 1 && b.consentDeletionDays <= 90) {
    next.consentDeletionDays = b.consentDeletionDays;
  }
  if (b.phoneTheme === 'dark' || b.phoneTheme === 'light') next.phoneTheme = b.phoneTheme;
  if (Array.isArray(b.profileQuestions)) {
    const keys = new Set();
    const qs = [];
    for (const q of b.profileQuestions) {
      const key = String(q.key || '').trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
      const label = String(q.label || '').trim();
      const options = (Array.isArray(q.options) ? q.options : [])
        .map((o) => String(o).trim())
        .filter(Boolean);
      const weight = Number(q.weight);
      if (!key || keys.has(key) || !label || options.length < 2) {
        return res.status(400).json({ error: 'bad_question', key });
      }
      keys.add(key);
      qs.push({ key, label, options: [...new Set(options)], weight: Number.isFinite(weight) ? weight : 1 });
    }
    if (qs.length < 1) return res.status(400).json({ error: 'need_questions' });
    next.profileQuestions = qs;
  }
  store.setSettings(next);
  io.emit('config', store.publicConfig());
  pushAllNodes();
  pushStats();
  res.json({ settings: store.settings });
});

app.post('/api/admin/participants/:id/hidden', requireAdmin, (req, res) => {
  const p = store.participants.get(req.params.id);
  if (!p) return res.status(404).json({ error: 'not_found' });
  store.update(p, { hidden: !!req.body?.hidden });
  pushNode(p);
  res.json({ participant: store.adminView(p) });
});

app.delete('/api/admin/participants/:id', requireAdmin, (req, res) => {
  const p = store.participants.get(req.params.id);
  if (!p) return res.status(404).json({ error: 'not_found' });
  store.removeParticipant(p.id);
  io.to(`p:${p.id}`).emit('removed');
  io.to('display').emit('node:removed', { id: p.id });
  pushStats();
  res.json({ ok: true });
});

app.post('/api/admin/purge-selfies', requireAdmin, async (req, res) => {
  await store.purgeSelfies();
  for (const p of store.participants.values()) pushMe(p);
  pushAllNodes();
  pushStats();
  res.json({ ok: true });
});

app.post('/api/admin/reset', requireAdmin, async (req, res) => {
  if (req.body?.confirm !== 'RESET') return res.status(400).json({ error: 'confirm_required' });
  await store.reset();
  io.emit('reset');
  pushEvent();
  pushStats();
  res.json({ ok: true });
});

// ---------- sockets ----------
io.on('connection', (socket) => {
  socket.on('participant:hello', ({ token } = {}, ack) => {
    const p = store.getByToken(token);
    if (!p) return typeof ack === 'function' && ack({ ok: false });
    socket.join(`p:${p.id}`);
    socket.data.pid = p.id;
    if (typeof ack === 'function') ack({ ok: true, me: store.meView(p), event: store.event });
  });

  socket.on('display:hello', (_, ack) => {
    socket.join('display');
    if (typeof ack === 'function') {
      ack({
        stats: store.stats(),
        config: store.publicConfig(),
        nodes: [...store.participants.values()].map(displayView),
      });
    }
  });

  socket.on('admin:hello', ({ password } = {}, ack) => {
    if (password !== ADMIN_PASSWORD) return typeof ack === 'function' && ack({ ok: false });
    socket.join('admin');
    if (typeof ack === 'function') ack({ ok: true, stats: store.stats() });
  });
});

store
  .init()
  .then(() => {
    server.listen(PORT, () => console.log(`[made-of-us] backend on :${PORT}`));
  })
  .catch((err) => {
    console.error('[made-of-us] failed to start:', err);
    process.exit(1);
  });