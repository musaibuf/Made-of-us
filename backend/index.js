// MADE OF US: single-file backend (Express + Socket.io + optional Postgres)
// Env: PORT, ADMIN_PASSWORD, DATABASE_URL, DATABASE_SSL, FRONTEND_ORIGIN,
//      ANTHROPIC_API_KEY (optional, for the AI manifesto), ANTHROPIC_MODEL (optional)

const http = require('http');
const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const { Server } = require('socket.io');
const { Pool } = require('pg');

// ============================== content bank (brief section 7) ==============================
// Written for a general learning theme. Swap key words and wording once HOH confirms its theme.

const KEY_POOL = [
  'CURIOUS', 'SHARE', 'MENTOR', 'GROW', 'LISTEN', 'BRIDGE', 'SPARK', 'ASK', 'TEACH', 'TRUST',
  'EXPLORE', 'REFLECT', 'ADAPT', 'CONNECT', 'BUILD', 'LEARN', 'SPEAK', 'LIFT', 'OWN', 'IMAGINE',
  'FOCUS', 'PRACTICE', 'TOGETHER', 'COURAGE', 'INSIGHT', 'CRAFT', 'RISE', 'OPEN', 'THRIVE', 'UNLOCK',
];

const SEQUENCE_SETS = [
  { title: 'Learning from experience', cards: ['Do it', 'Reflect on it', 'Draw a lesson', 'Try it again differently', 'Share it'] },
  { title: 'Giving feedback', cards: ['Describe the situation', 'Describe the behaviour', 'Explain the impact', 'Listen', 'Agree a next step'] },
  { title: 'Solving a problem', cards: ['Define the problem', 'Find the root cause', 'Generate options', 'Choose and act', 'Review the result'] },
  { title: 'Running a good meeting', cards: ['Set the purpose', 'Share the agenda', 'Hear every voice', 'Decide', 'Confirm owners and dates'] },
  { title: 'Learning a new skill', cards: ['Watch it done', 'Try it with support', 'Practise alone', 'Get feedback', 'Teach someone else'] },
  { title: 'Handling change', cards: ['Understand why', 'Ask questions', 'Try the new way', 'Notice what works', 'Help others adjust'] },
];

const PAIR_SETS = [
  [
    ['Growth mindset', 'Abilities grow with effort'],
    ['Psychological safety', 'It is safe to speak up'],
    ['Feedback', 'Information to help someone improve'],
    ['Reflection', 'Looking back to learn'],
  ],
  [
    ['Mentor', 'Guides your growth'],
    ['Coach', 'Asks questions to unlock answers'],
    ['Sponsor', 'Speaks up for you'],
    ['Peer', 'Learns alongside you'],
  ],
  [
    ['70', 'Learning from experience'],
    ['20', 'Learning from others'],
    ['10', 'Formal training'],
    ['100', 'Learning never stops'],
  ],
  [
    ['Curiosity', 'Asking why'],
    ['Ownership', 'Acting without being asked'],
    ['Collaboration', 'Winning together'],
    ['Agility', 'Adapting quickly'],
  ],
];

const WEAVE_SET = [
  { clue: 'What you do before you speak, if you are smart', word: 'LISTEN' },
  { clue: 'The question that starts every discovery', word: 'WHY' },
  { clue: 'A small fire that starts a big idea', word: 'SPARK' },
  { clue: 'What connects two sides of a river, or two teams', word: 'BRIDGE' },
  { clue: 'Someone who has walked the path and helps you walk it', word: 'MENTOR' },
  { clue: 'What plants and people both need to do', word: 'GROW' },
  { clue: 'The opposite of a silo', word: 'SHARE' },
  { clue: 'The habit of always wanting to know more', word: 'CURIOUS' },
  { clue: 'What trust lets a team do safely', word: 'SPEAK' },
  { clue: 'A step forward after you fall', word: 'LEARN' },
];

// correct = index of the best answer in options
const SCENARIOS = [
  { area: 'Learning and growth', q: 'You finish a two-day course full of useful ideas. What makes them most likely to stick?', options: ['Apply one idea at work this week and tell your manager', 'Save your notes to read later', 'Share the slides on your team group', 'Wait for the refresher course'], correct: 0, why: 'Using a new skill within days, with someone holding you to it, is what makes training transfer.' },
  { area: 'Learning and growth', q: "A colleague says: 'I'm just not a numbers person.' What is the best reply?", options: ["'Fair enough, play to your strengths'", "'Not yet. Want to go through one report together?'", 'Send them a course link', 'Do the numbers for them'], correct: 1, why: "'Not yet' signals that ability grows with effort, and practical help makes it real." },
  { area: 'Learning and growth', q: 'You have 30 free minutes a week for learning. What is the most effective use?', options: ['Binge two hours once a month', 'Scroll industry news', 'One short focused session every week, then try it out', 'Save it all for the year end'], correct: 2, why: 'Short, spaced practice beats cramming for long-term memory.' },
  { area: 'Learning and growth', q: 'A new system has been rolled out and you are struggling with it. Best first move?', options: ['Avoid it until formal training', 'Keep using the old way quietly', 'Complain in the team chat', 'Ask a colleague who uses it well for ten minutes of help'], correct: 3, why: 'Most workplace learning happens through other people, and asking early saves weeks.' },
  { area: 'Learning and growth', q: "Where does most of a professional's learning usually come from?", options: ['Experience on the job', 'Formal courses', 'Reading books', 'Exams and certifications'], correct: 0, why: 'The 70-20-10 idea: most learning comes from doing, then from others, then from courses.' },
  { area: 'Leadership', q: 'Your team missed a deadline. How do you open the review?', options: ["'Who dropped the ball?'", "'What happened, and what will we do differently?'", 'Remind everyone of the consequences', 'Skip the review and move on'], correct: 1, why: 'Blame shuts people down. Learning-focused reviews surface the real causes.' },
  { area: 'Leadership', q: 'A quiet team member rarely speaks in meetings. What helps most?', options: ['Leave them be', 'Put a hard question to them in front of everyone', 'Ask for their view before the meeting, or invite them in on a specific point', 'Tell them to speak up more'], correct: 2, why: 'Making it easy and specific to contribute builds confidence.' },
  { area: 'Leadership', q: 'You need to delegate a task you could do faster yourself. Best approach?', options: ['Just do it yourself', 'Hand it over and walk away', 'Give them a step-by-step script', 'Agree the outcome, deadline and check-in, and let them choose how'], correct: 3, why: 'Clear outcomes plus freedom on method builds capability and ownership.' },
  { area: 'Leadership', q: 'Two strong performers in your team are in conflict. What do you do?', options: ['Hear each separately, then bring them together around a shared goal', 'Wait for it to blow over', 'Back the more senior one', 'Send it straight to HR'], correct: 0, why: 'Early, fair, goal-focused conversations stop conflict from spreading.' },
  { area: 'Leadership', q: 'You made a mistake that affected your team. What is the best response?', options: ['Fix it quietly and say nothing', 'Own it openly and share what you learned', 'Explain why it was not really your fault', 'Move on quickly'], correct: 1, why: 'When leaders admit mistakes, teams feel safe to speak up about theirs.' },
  { area: 'Feedback', q: 'Which is the most useful piece of feedback?', options: ["'You're careless with details.'", "'Let's discuss it at your annual appraisal.'", "'In today's client call the figures were outdated, which made us look unprepared. Can we check them before the next one?'", "'Some people think you could be more careful.'"], correct: 2, why: 'Situation, behaviour, impact and a next step make feedback clear and fair.' },
  { area: 'Feedback', q: 'You receive critical feedback you disagree with. What is the best first step?', options: ['Defend yourself immediately', 'Ignore it', 'Come back with feedback about them', 'Thank them, ask for an example, and reflect before responding'], correct: 3, why: 'Curiosity first keeps the door open, even when you end up disagreeing.' },
  { area: 'Feedback', q: 'When is feedback most useful?', options: ['Soon after the moment it relates to', 'Once a year at appraisal', 'Only when something goes wrong', 'In a group email'], correct: 0, why: 'Timely feedback is easier to connect to the behaviour and act on.' },
  { area: 'Collaboration', q: 'A request from another department lands on your desk. It is not in your KPIs. What do you do?', options: ['Ignore it', 'Understand what they need, then help or connect them to the right person', 'Forward it without a note', 'Say it is not your job'], correct: 1, why: 'Organisations move at the speed of their handovers between teams.' },
  { area: 'Collaboration', q: 'Your team found a fix that would help another team too. What do you do?', options: ["Keep it as your team's edge", 'Wait until they ask', 'Share it with them', 'Save it for your appraisal'], correct: 2, why: 'Knowledge that stays in one team is value the organisation has already paid for and lost.' },
  { area: 'Collaboration', q: 'A cross-functional project is starting. What should the first meeting focus on?', options: ['What went wrong on the last project', 'Jump straight into tasks', "Each team's own priorities", 'The shared goal, roles, and how you will decide and communicate'], correct: 3, why: 'Teams that agree how they will work together early avoid most later conflict.' },
  { area: 'Collaboration', q: 'You need information from a team you have never worked with. Best approach?', options: ['Call or walk over, introduce yourself and explain why it matters', 'Send a formal email to their head', 'Work around them', 'Ask your boss to escalate'], correct: 0, why: 'A personal introduction builds a bridge you will use again.' },
  { area: 'Collaboration', q: 'In a meeting, someone from another department uses jargon you do not understand. What do you do?', options: ['Nod along', 'Ask them to explain. Others are probably confused too', 'Google it later', 'Stop paying attention'], correct: 1, why: 'Asking a simple question is a gift to everyone else in the room.' },
  { area: 'Problem solving', q: 'A problem keeps coming back no matter how often it is fixed. What do you do?', options: ['Fix the symptom again', 'Blame the process', "Keep asking 'why' until you find the root cause", 'Wait for the next audit'], correct: 2, why: 'Recurring problems usually have a cause the quick fix never reaches.' },
  { area: 'Problem solving', q: 'In a brainstorm, what produces more and better ideas?', options: ['The senior person speaks first', 'Discuss each idea as it comes', 'Only invite experts', 'Everyone writes ideas silently first, then shares'], correct: 3, why: 'Silent idea generation stops the loudest or most senior voice from anchoring the group.' },
  { area: 'Problem solving', q: 'You must decide today with incomplete data. Best approach?', options: ['Decide on the best information, state your assumptions and set a review point', 'Wait until all the data is in', 'Toss a coin', 'Pass it to someone else'], correct: 0, why: 'Good decisions under uncertainty are made explicit and revisited.' },
  { area: 'Problem solving', q: 'Your well-planned experiment failed. What now?', options: ['Keep it quiet', 'Share what you learned so others do not repeat it', 'Never try something new again', 'Find someone to blame'], correct: 1, why: 'A failure that teaches others is a good investment.' },
  { area: 'Future of work and AI', q: 'An AI tool gives you a confident answer for a client report. What do you do?', options: ['Paste it in directly', 'Never use AI for work', 'Check the facts and sources before using it', 'Ask the AI if it is sure'], correct: 2, why: 'AI can sound certain and still be wrong. Human judgement stays accountable.' },
  { area: 'Future of work and AI', q: 'As AI takes over routine tasks, which skill grows in value?', options: ['Memorising procedures', 'Typing speed', 'Manual data entry', 'Judgement, asking good questions and working with people'], correct: 3, why: 'The work that remains is the work machines find hardest.' },
  { area: 'Future of work and AI', q: 'A colleague is anxious that AI will replace their role. Best response?', options: ['Explore together which tasks AI could help with and what skills to build', "'Don't worry about it'", "'You'll just have to accept it'", 'Avoid the topic'], correct: 0, why: 'Turning fear into a learning plan gives people control.' },
  { area: 'Future of work and AI', q: 'You want to use a public AI tool on company data. What first?', options: ['Go ahead if it is quick', 'Check the policy and remove anything confidential', 'Use a personal account instead', 'Ask a friend if it is fine'], correct: 1, why: 'Data shared with public tools can leave your control.' },
  { area: 'Values and customers', q: 'A customer complains about something that was not your fault. What do you do?', options: ['Redirect them to another team', 'Explain the policy', 'Own their experience, fix it or find who can, and follow up', 'Say it is not your department'], correct: 2, why: 'To the customer there is only one organisation.' },
  { area: 'Values and customers', q: 'You notice a colleague cutting a corner that could cause harm. What do you do?', options: ['Ignore it', 'Post about it anonymously', 'Do the same to save time', 'Raise it with them directly and respectfully, and escalate if needed'], correct: 3, why: 'Speaking up early protects people and the organisation.' },
  { area: 'Values and customers', q: 'Your team hit its target, but a new joiner struggled. What next?', options: ['Celebrate, then check in with the new joiner and pair them with someone', 'Celebrate and move on', 'Note it for their appraisal', 'Move them out of the team'], correct: 0, why: 'High-performing teams lift everyone, not just the result.' },
  { area: 'Values and customers', q: 'You learn something valuable at this Learning Fair. What is the best next step?', options: ['Keep it to yourself', 'Teach it to one colleague within a week', 'Post a selfie about it', 'Wait to see if you need it'], correct: 1, why: 'Teaching something is one of the fastest ways to make it your own.' },
];

const CONNECTION_PROMPTS = [
  'What is the best thing you learned this year?',
  'What does your team do that most of HOH does not know about?',
  'Who at HOH taught you something important?',
  'What is one skill you want to build next?',
  'What would make your job easier that someone in another team could help with?',
  'Which session are you most excited about at this fair?',
  'What is a mistake that taught you something?',
  'If you could swap jobs with someone for a day, whose would it be?',
];

const HUDDLE_PROMPT = '60-second hello. Name, what you do, and one thing you want to learn this year.';

const FALLBACK_MANIFESTO = [
  'We learn by doing, and we learn from each other.',
  'We ask early, share freely and teach what we know.',
  'We grow when we cross the lines between our teams.',
  'Every one of us is a piece of the bigger picture.',
  'At HOH, we are made of us.',
];

// ============================== config ==============================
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
// Keys must match BEACON_SYMBOLS in the frontend App.js
const BEACON_SYMBOLS = [
  'star', 'moon', 'sun', 'heart', 'diamond', 'triangle', 'circle', 'square',
  'cloud', 'bolt', 'leaf', 'flower', 'anchor', 'feather', 'key', 'crown',
  'flame', 'droplet', 'snowflake', 'music', 'bell', 'umbrella', 'rocket', 'compass',
  'globe', 'shield', 'bird', 'fish', 'mountain', 'tree', 'sprout', 'waves',
  'plane', 'car', 'bike', 'boat', 'trophy', 'gift', 'camera', 'bulb',
  'puzzle', 'cat', 'dog', 'rabbit', 'turtle', 'apple', 'cherry', 'cup',
];
const SYMBOL_LABELS = {
  star: 'star', moon: 'crescent', sun: 'sun', heart: 'heart', diamond: 'diamond', triangle: 'triangle',
  circle: 'circle', square: 'square', cloud: 'cloud', bolt: 'lightning', leaf: 'leaf', flower: 'flower',
  anchor: 'anchor', feather: 'feather', key: 'key', crown: 'crown', flame: 'flame', droplet: 'drop',
  snowflake: 'snowflake', music: 'music note', bell: 'bell', umbrella: 'umbrella', rocket: 'rocket',
  compass: 'compass', globe: 'globe', shield: 'shield', bird: 'bird', fish: 'fish', mountain: 'mountain',
  tree: 'tree', sprout: 'sprout', waves: 'waves', plane: 'plane', car: 'car', bike: 'bicycle', boat: 'boat',
  trophy: 'trophy', gift: 'gift', camera: 'camera', bulb: 'light bulb', puzzle: 'puzzle piece', cat: 'cat',
  dog: 'dog', rabbit: 'rabbit', turtle: 'turtle', apple: 'apple', cherry: 'cherry', cup: 'cup',
};

const DEFAULT_SETTINGS = {
  eventName: 'MADE OF US',
  eventSubtitle: 'HOH Learning Fair 2027',
  joinUrl: '', // blank = use the frontend origin
  teamCount: 20,
  consentDeletionDays: 7,
  phoneTheme: 'dark', // dark | light
  flagAreas: ['Left steps', 'Centre steps', 'Right steps', 'Floor'],
  // timers and thresholds (seconds unless noted)
  puzzleHintSeconds: 45,
  rescueOfferSeconds: 180,
  hintNameSeconds: 60,
  hintFunctionSeconds: 120,
  hintPulseSeconds: 180,
  staleDeliveryMinutes: 5,
  finalHoldPercent: 70,
  finalTriggerPercent: 85,
  connectionPromptSeconds: 20,
  manifestoPrompt: 'At HOH, learning means…',
  fallbackManifesto: FALLBACK_MANIFESTO,
  launchTitle: 'The HOH Learning Fair 2027 is open',
  launchAgenda: ['Opening keynote', 'Learning sessions across the venue', 'Experience zones and booths', 'Day 1 close and networking'],
  mosaicTiles: 2400,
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

const STAGES = ['join', 'formation', 'huddle', 'level1', 'roundA', 'roundB', 'final', 'manifesto', 'launch'];
const stageIndex = (s) => STAGES.indexOf(s);

const DEFAULT_EVENT = {
  joinOpen: false,
  stage: 'join',
  stageAt: null,
  formedAt: null,
  l1At: null,
  aAt: null,
  bAt: null,
  finalAt: null,
  finalComplete: false,
  finalCompleteAt: null,
  manifesto: null, // { lines, top, source, approved, generatedAt, count }
  tour: { mode: 'auto', team: null, at: null },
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
    this.teams = []; // [{ id, number, colour, hex, memberIds, area, profile }]
    this.missions = []; // bonus missions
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
      if (row.key === 'teams') this.teams = row.value || [];
      if (row.key === 'missions') this.missions = row.value || [];
    }
    const ps = await this.pool.query('SELECT data FROM mou_participants');
    for (const row of ps.rows) this.index(row.data);
    const ss = await this.pool.query('SELECT participant_id, image FROM mou_selfies');
    for (const row of ss.rows) this.selfies.set(row.participant_id, row.image);
    console.log(`[store] loaded ${this.participants.size} participants, ${this.selfies.size} selfies, ${this.teams.length} teams`);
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
    if (!this.pool) return Promise.resolve();
    // Coalesce rapid updates to the same participant into one write.
    if (!this.dirty) this.dirty = new Set();
    this.dirty.add(p.id);
    if (!this.flushTimer) {
      this.flushTimer = setTimeout(() => this.flush(), 250);
    }
    return Promise.resolve();
  }

  flush() {
    this.flushTimer = null;
    const ids = [...(this.dirty || [])];
    this.dirty = new Set();
    for (const id of ids) {
      const p = this.participants.get(id);
      if (!p) continue;
      const snapshot = JSON.parse(JSON.stringify(p));
      this.queue(`p:${id}`, () =>
        this.pool.query(
          `INSERT INTO mou_participants (id, data, updated_at) VALUES ($1, $2, now())
           ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
          [id, snapshot]
        )
      );
    }
  }

  persistKv(key, value) {
    return this.queue(`kv:${key}`, () =>
      this.pool.query(
        `INSERT INTO mou_kv (key, value) VALUES ($1, $2)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
        [key, JSON.stringify(value)]
      )
    );
  }

  saveTeams() {
    this.persistKv('teams', this.teams);
  }

  saveMissions() {
    this.persistKv('missions', this.missions);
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
      absent: false,
      teamId: null,
      beacon: null, // { teamNumber, colour, hex, symbol } once teams form
      l1: null,
      r: { A: null, B: null },
      stuck: null, // { since, context }
      rescues: 0,
      sought: { A: false, B: false },
      connection: null, // { prompt, withName, at }
      manifesto: null, // { text, at, hidden }
      holding: false,
      lastSeen: Date.now(),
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

  byShortCode(code) {
    const id = this.byCode.get(String(code));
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
    const team = this.teams.find((t) => t.id === p.teamId);
    if (team) {
      team.memberIds = team.memberIds.filter((m) => m !== id);
      this.saveTeams();
    }
    if (this.dirty) this.dirty.delete(id);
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
    this.teams = [];
    this.missions = [];
    this.dirty = new Set();
    this.event = clone(DEFAULT_EVENT);
    await this.queue('reset', async () => {
      await this.pool.query('DELETE FROM mou_selfies');
      await this.pool.query('DELETE FROM mou_participants');
    });
    this.persistKv('event', this.event);
    this.saveTeams();
    this.saveMissions();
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

  active() {
    return [...this.participants.values()].filter((p) => !p.absent);
  }

  team(id) {
    return this.teams.find((t) => t.id === id) || null;
  }

  publicConfig() {
    const s = this.settings;
    return {
      eventName: s.eventName,
      eventSubtitle: s.eventSubtitle,
      joinUrl: s.joinUrl,
      consentDeletionDays: s.consentDeletionDays,
      phoneTheme: s.phoneTheme || 'dark',
      manifestoPrompt: s.manifestoPrompt,
      puzzleHintSeconds: s.puzzleHintSeconds,
      rescueOfferSeconds: s.rescueOfferSeconds,
      hintNameSeconds: s.hintNameSeconds,
      hintFunctionSeconds: s.hintFunctionSeconds,
      hintPulseSeconds: s.hintPulseSeconds,
      connectionPromptSeconds: s.connectionPromptSeconds,
      finalHoldPercent: s.finalHoldPercent,
      launchTitle: s.launchTitle,
      launchAgenda: s.launchAgenda,
      mosaicTiles: s.mosaicTiles,
      profileQuestions: s.profileQuestions.map(({ key, label, options }) => ({ key, label, options })),
      event: this.event,
    };
  }
}

const store = new Store();

// ============================== game engine ==============================

const now = () => Date.now();
const shuffle = (arr) => {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const pickOne = (arr) => arr[crypto.randomInt(arr.length)];
const firstName = (name = '') => name.trim().split(/\s+/)[0] || name;
const normKey = (s) => String(s || '').trim().toUpperCase().replace(/[^A-Z]/g, '');
const parseCode = (raw) => {
  const m = String(raw || '').match(/(\d{4})/);
  return m ? m[1] : null;
};

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven',
  'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
const numWord = (n) => NUMBER_WORDS[n] || String(n);

// ---------- progress ----------
function eventsOf(p) {
  let n = 0;
  if (p.l1?.deliveredAt) n++;
  if (p.l1?.receivedAt) n++;
  for (const R of ['A', 'B']) {
    if (p.r?.[R]?.deliveredAt) n++;
    if (p.r?.[R]?.receivedAt) n++;
  }
  return n;
}
const l1Unlocked = (p) => !!(p.l1 && (p.l1.receivedAt || p.l1.released));
const roundUnlocked = (p, R) => {
  const st = stageIndex(store.event.stage);
  if (R === 'A') return st >= stageIndex('roundA') && !!p.r?.A && l1Unlocked(p);
  return st >= stageIndex('roundB') && !!p.r?.B && !!(p.r.A && (p.r.A.receivedAt || p.r.A.released));
};
const fullyConnected = (p) => !!(p.r?.B && (p.r.B.receivedAt || p.r.B.released));

function tileLevel(p) {
  if (store.event.finalComplete) return 1;
  return eventsOf(p) / 6;
}

// ---------- target info for hint trail and key pass ----------
function personCard(t) {
  if (!t) return null;
  const team = store.team(t.teamId);
  return {
    id: t.id,
    firstName: firstName(t.name),
    name: t.name,
    teamNumber: team?.number ?? null,
    colour: team?.colour ?? null,
    hex: team?.hex ?? null,
    symbol: t.beacon?.symbol ?? null,
    symbolLabel: SYMBOL_LABELS[t.beacon?.symbol] || '',
    function: t.profile?.function || '',
    area: team?.area || '',
  };
}

// ---------- phone view ----------
function scenarioView(p, R) {
  const r = p.r?.[R];
  if (!r) return null;
  const sc = SCENARIOS[r.scenario];
  const target = r.giveTo ? store.participants.get(r.giveTo) : null;
  return {
    unlocked: roundUnlocked(p, R),
    area: sc.area,
    question: sc.q,
    options: r.order.map((i) => sc.options[i]),
    attempts: r.attempts,
    locked: r.attempts >= 2 && !r.correctAt,
    correct: !!r.correctAt,
    why: r.correctAt ? sc.why : null,
    solvedBy: r.solvedBy || null,
    giveTo: r.correctAt && !r.mission ? personCard(target) : null,
    createdAt: r.createdAt || null,
    deliveredAt: r.deliveredAt || null,
    handedToMission: !!r.mission,
    expectingDelivery: !!r.expecting,
    receivedAt: r.receivedAt || null,
    released: !!r.released,
  };
}

function meView(p) {
  const team = store.team(p.teamId);
  const ev = store.event;
  const l1 = p.l1;
  let l1View = null;
  if (l1) {
    const giveTo = l1.giveTo ? store.participants.get(l1.giveTo) : null;
    l1View = {
      late: !!l1.late,
      puzzle: l1.puzzle || null,
      startedAt: l1.startedAt || null,
      solved: !!l1.solvedAt,
      solvedBy: l1.solvedBy || null,
      key: l1.solvedAt ? l1.key : null,
      giveTo: l1.solvedAt ? personCard(giveTo) : null,
      deliveredAt: l1.deliveredAt || null,
      expecting: !!l1.from,
      receivedAt: l1.receivedAt || null,
      released: !!l1.released,
    };
  }
  return {
    id: p.id,
    shortCode: p.shortCode,
    name: p.name,
    profile: p.profile,
    photoChoice: p.photoChoice,
    hasSelfie: p.hasSelfie,
    teamId: p.teamId,
    team: team
      ? { number: team.number, colour: team.colour, hex: team.hex, area: team.area, profile: team.profile, size: team.memberIds.length }
      : null,
    beacon: p.beacon,
    stage: ev.stage,
    absent: !!p.absent,
    l1: l1View,
    A: scenarioView(p, 'A'),
    B: scenarioView(p, 'B'),
    events: eventsOf(p),
    fullyConnected: fullyConnected(p),
    stuck: p.stuck,
    rescues: p.rescues || 0,
    sought: !!(p.sought?.A || p.sought?.B),
    connection: p.connection,
    manifesto: p.manifesto ? { text: p.manifesto.text } : null,
    holding: !!p.holding,
    finalComplete: !!ev.finalComplete,
    manifestoLines: ev.stage === 'manifesto' || ev.stage === 'launch' ? ev.manifesto?.lines || null : null,
    serverNow: now(),
  };
}

function adminView(p) {
  const team = store.team(p.teamId);
  return {
    id: p.id,
    shortCode: p.shortCode,
    name: p.name,
    profile: p.profile,
    photoChoice: p.photoChoice,
    hasSelfie: p.hasSelfie,
    hidden: p.hidden,
    absent: !!p.absent,
    teamNumber: team?.number ?? null,
    hex: team?.hex ?? null,
    events: eventsOf(p),
    stuck: !!p.stuck,
    rescues: p.rescues || 0,
    joinedAt: p.joinedAt,
  };
}

// ---------- team formation (brief 8.3) ----------
function tenureYears(label = '') {
  const nums = (label.match(/\d+(\.\d+)?/g) || []).map(Number);
  if (!nums.length) return 0;
  if (/less than/i.test(label)) return nums[0] / 2;
  if (/more than|over|\+/i.test(label)) return nums[0] + 2;
  if (nums.length >= 2) return (nums[0] + nums[1]) / 2;
  return nums[0];
}

function teamProfile(team) {
  const members = team.memberIds.map((id) => store.participants.get(id)).filter(Boolean);
  const distinct = (key) => new Set(members.map((m) => m.profile?.[key]).filter(Boolean)).size;
  const years = Math.round(members.reduce((s, m) => s + tenureYears(m.profile?.tenure), 0));
  const fn = distinct('function');
  const loc = distinct('location');
  const grades = distinct('grade');
  const parts = [];
  if (fn) parts.push(`${numWord(fn)} function${fn === 1 ? '' : 's'}`);
  if (loc) parts.push(`${numWord(loc)} location${loc === 1 ? '' : 's'}`);
  if (grades) parts.push(`${numWord(grades)} grade band${grades === 1 ? '' : 's'}`);
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0] || 'a great mix';
  return `Team ${team.number}: ${list}, with ${years} combined years at HOH.`;
}

function formTeams() {
  const s = store.settings;
  const people = store.active();
  const T = Math.max(2, Math.min(TEAM_COLOURS.length, Number(s.teamCount) || 20, people.length));
  const qs = s.profileQuestions;
  const keys = qs.map((q) => q.key);
  const weights = Object.fromEntries(qs.map((q) => [q.key, Number(q.weight) || 0]));

  // 1. stratified dealing: sort by composite key, deal round robin
  const sorted = shuffle(people).sort((a, b) => {
    for (const k of keys) {
      const av = a.profile?.[k] || '';
      const bv = b.profile?.[k] || '';
      if (av !== bv) return av < bv ? -1 : 1;
    }
    return 0;
  });
  const teams = Array.from({ length: T }, () => []);
  sorted.forEach((p, i) => teams[i % T].push(p));

  // 2. swap improvement on weighted distinct-value diversity
  const counts = teams.map((members) => {
    const c = {};
    for (const k of keys) c[k] = new Map();
    for (const m of members) for (const k of keys) {
      const v = m.profile?.[k];
      c[k].set(v, (c[k].get(v) || 0) + 1);
    }
    return c;
  });
  const deltaRemove = (c, k, v) => (c[k].get(v) === 1 ? -1 : 0);
  const deltaAdd = (c, k, v) => (c[k].get(v) ? 0 : 1);
  const budget = now() + 1500;
  let iterations = 0;
  while (now() < budget && iterations < 400000) {
    iterations++;
    const t1 = crypto.randomInt(T);
    let t2 = crypto.randomInt(T - 1);
    if (t2 >= t1) t2++;
    const i1 = crypto.randomInt(teams[t1].length);
    const i2 = crypto.randomInt(teams[t2].length);
    const a = teams[t1][i1];
    const b = teams[t2][i2];
    let gain = 0;
    for (const k of keys) {
      const va = a.profile?.[k];
      const vb = b.profile?.[k];
      if (va === vb) continue;
      const w = weights[k];
      gain += w * (deltaRemove(counts[t1], k, va) + deltaAdd(counts[t1], k, vb));
      gain += w * (deltaRemove(counts[t2], k, vb) + deltaAdd(counts[t2], k, va));
    }
    if (gain > 0) {
      teams[t1][i1] = b;
      teams[t2][i2] = a;
      for (const k of keys) {
        const va = a.profile?.[k];
        const vb = b.profile?.[k];
        counts[t1][k].set(va, counts[t1][k].get(va) - 1);
        counts[t1][k].set(vb, (counts[t1][k].get(vb) || 0) + 1);
        counts[t2][k].set(vb, counts[t2][k].get(vb) - 1);
        counts[t2][k].set(va, (counts[t2][k].get(va) || 0) + 1);
        if (counts[t1][k].get(va) === 0) counts[t1][k].delete(va);
        if (counts[t2][k].get(vb) === 0) counts[t2][k].delete(vb);
      }
    }
  }

  // 3. teams, colours, flag areas, beacons
  const areas = (s.flagAreas || []).filter(Boolean);
  store.teams = teams.map((members, i) => {
    const colour = TEAM_COLOURS[i];
    const team = {
      id: `t${i + 1}`,
      number: i + 1,
      colour: colour.name,
      hex: colour.hex,
      memberIds: members.map((m) => m.id),
      area: areas.length ? areas[Math.floor((i * areas.length) / T)] : '',
      profile: '',
    };
    const symbols = shuffle(BEACON_SYMBOLS);
    members.forEach((m, j) => {
      store.update(m, {
        teamId: team.id,
        beacon: { teamNumber: team.number, colour: team.colour, hex: team.hex, symbol: symbols[j % symbols.length] },
      });
    });
    return team;
  });
  for (const team of store.teams) team.profile = teamProfile(team);
  store.saveTeams();
  return { teams: store.teams.length, iterations };
}

function teamOfLateJoiner(p) {
  if (!store.teams.length) return;
  const team = store.teams.slice().sort((a, b) => a.memberIds.length - b.memberIds.length)[0];
  const used = new Set(team.memberIds.map((id) => store.participants.get(id)?.beacon?.symbol));
  const free = BEACON_SYMBOLS.filter((s) => !used.has(s));
  team.memberIds.push(p.id);
  store.update(p, {
    teamId: team.id,
    beacon: { teamNumber: team.number, colour: team.colour, hex: team.hex, symbol: free.length ? pickOne(free) : pickOne(BEACON_SYMBOLS) },
  });
  team.profile = teamProfile(team);
  store.saveTeams();

  const st = stageIndex(store.event.stage);
  if (st >= stageIndex('level1')) {
    // Level 1 already running: start at Round A with an auto-unlocked card
    store.update(p, { l1: { late: true, released: true, releasedAt: now() } });
  }
  if (st >= stageIndex('roundA')) insertIntoRound(p, 'A');
  if (st >= stageIndex('roundB')) insertIntoRound(p, 'B');
}

// ---------- Level 1 puzzles (brief 7.1) ----------
const PUZZLE_TYPES = ['slide', 'sequence', 'pair', 'weave'];
const SOLVED_SLIDE = [1, 2, 3, 4, 5, 6, 7, 8, 0];

function scrambleSlide(moves = 18) {
  let s = SOLVED_SLIDE.slice();
  let prev = -1;
  for (let m = 0; m < moves; m++) {
    const z = s.indexOf(0);
    const r = Math.floor(z / 3);
    const c = z % 3;
    const opts = [];
    if (r > 0) opts.push(z - 3);
    if (r < 2) opts.push(z + 3);
    if (c > 0) opts.push(z - 1);
    if (c < 2) opts.push(z + 1);
    const choices = opts.filter((o) => o !== prev);
    const t = pickOne(choices);
    [s[z], s[t]] = [s[t], s[z]];
    prev = z;
  }
  if (s.join() === SOLVED_SLIDE.join()) return scrambleSlide(moves);
  return s;
}

function makePuzzle(type) {
  if (type === 'slide') {
    const key = pickOne(KEY_POOL);
    return { key, puzzle: { type, tiles: scrambleSlide(), word: key }, answer: SOLVED_SLIDE.join(',') };
  }
  if (type === 'sequence') {
    const set = pickOne(SEQUENCE_SETS);
    let cards = shuffle(set.cards);
    while (cards.join('|') === set.cards.join('|')) cards = shuffle(set.cards);
    return {
      key: pickOne(KEY_POOL),
      puzzle: { type, title: set.title, cards, hint: { first: set.cards[0] } },
      answer: set.cards.join('|'),
    };
  }
  if (type === 'pair') {
    const set = pickOne(PAIR_SETS);
    const lock = pickOne(set);
    return {
      key: pickOne(KEY_POOL),
      puzzle: {
        type,
        concepts: shuffle(set.map((x) => x[0])),
        meanings: shuffle(set.map((x) => x[1])),
        hint: { concept: lock[0], meaning: lock[1] },
      },
      answer: set.map(([c, m]) => `${c}=${m}`).sort().join('|'),
    };
  }
  const w = pickOne(WEAVE_SET);
  let letters = shuffle(w.word.split(''));
  while (letters.join('') === w.word && w.word.length > 2) letters = shuffle(w.word.split(''));
  return {
    key: w.word,
    puzzle: { type: 'weave', clue: w.clue, letters, length: w.word.length, hint: { first: w.word[0], last: w.word[w.word.length - 1] } },
    answer: w.word,
  };
}

function normaliseL1Answer(type, answer) {
  if (type === 'slide') return Array.isArray(answer) ? answer.map(Number).join(',') : String(answer);
  if (type === 'sequence') return Array.isArray(answer) ? answer.join('|') : String(answer);
  if (type === 'pair') {
    if (!answer || typeof answer !== 'object') return '';
    return Object.entries(answer).map(([c, m]) => `${c}=${m}`).sort().join('|');
  }
  return normKey(Array.isArray(answer) ? answer.join('') : answer);
}

function startLevel1() {
  for (const team of store.teams) {
    const members = shuffle(team.memberIds.map((id) => store.participants.get(id)).filter((m) => m && !m.absent));
    const offset = crypto.randomInt(PUZZLE_TYPES.length);
    members.forEach((m, i) => {
      const next = members[(i + 1) % members.length];
      const prev = members[(i - 1 + members.length) % members.length];
      const pz = makePuzzle(PUZZLE_TYPES[(i + offset) % PUZZLE_TYPES.length]);
      const solo = members.length === 1;
      store.update(m, {
        l1: {
          puzzle: pz.puzzle,
          answer: pz.answer,
          key: pz.key,
          startedAt: now(),
          giveTo: solo ? null : next.id,
          from: solo ? null : prev.id,
          released: solo,
        },
      });
    });
  }
}

function solveL1(p, answer, rescuer) {
  const l1 = p.l1;
  if (!l1 || !l1.puzzle) return { error: 'no_puzzle' };
  if (l1.solvedAt) return { ok: true, already: true };
  if (normaliseL1Answer(l1.puzzle.type, answer) !== l1.answer) return { error: 'wrong' };
  l1.solvedAt = now();
  l1.solvedBy = rescuer ? rescuer.id : 'self';
  if (p.stuck?.context === 'l1') p.stuck = null;
  store.persistParticipant(p);
  return { ok: true };
}

function receiveKey(p, typed) {
  const l1 = p.l1;
  if (!l1 || !l1.from) return { error: 'no_key_expected' };
  if (l1.receivedAt) return { ok: true, already: true };
  const giver = store.participants.get(l1.from);
  if (!giver || !giver.l1?.solvedAt) return { error: 'giver_not_ready' };
  if (normKey(typed) !== normKey(giver.l1.key)) return { error: 'wrong_key' };
  l1.receivedAt = now();
  giver.l1.deliveredAt = now();
  store.persistParticipant(p);
  store.persistParticipant(giver);
  return { ok: true, giver };
}

// ---------- Level 2 matching (brief 8.3) ----------
function assignScenarios(p) {
  if (p.r?.A?.scenario !== undefined && p.r?.B?.scenario !== undefined) return;
  const [a, b] = shuffle(SCENARIOS.map((_, i) => i)).slice(0, 2);
  const mk = (i) => ({ scenario: i, order: shuffle([0, 1, 2, 3]), attempts: 0 });
  p.r = { A: p.r?.A || mk(a), B: p.r?.B || mk(b) };
}

function buildMatching(R) {
  const people = store.active().filter((p) => p.teamId);
  const n = people.length;
  if (n < 2) return { matched: 0, violations: 0 };
  const teamOf = (p) => p.teamId;
  const aTargetTeam = (p) => {
    const t = p.r?.A?.giveTo ? store.participants.get(p.r.A.giveTo) : null;
    return t ? t.teamId : null;
  };
  const valid = (g, r) => {
    if (g === r) return false;
    if (teamOf(g) === teamOf(r)) return false;
    if (R === 'B' && aTargetTeam(g) && aTargetTeam(g) === teamOf(r)) return false;
    return true;
  };
  // random permutation, then repair violations by swapping receivers
  let recv = shuffle(people);
  for (let pass = 0; pass < 60; pass++) {
    let bad = 0;
    for (let i = 0; i < n; i++) {
      if (valid(people[i], recv[i])) continue;
      bad++;
      for (let tries = 0; tries < 80; tries++) {
        const j = crypto.randomInt(n);
        if (j === i) continue;
        if (valid(people[i], recv[j]) && valid(people[j], recv[i])) {
          [recv[i], recv[j]] = [recv[j], recv[i]];
          bad--;
          break;
        }
      }
    }
    if (bad === 0) break;
  }
  let violations = 0;
  people.forEach((g, i) => {
    const r = recv[i];
    assignScenarios(g);
    assignScenarios(r);
    if (!valid(g, r)) {
      violations++;
      return;
    }
    g.r[R].giveTo = r.id;
    r.r[R].expecting = true;
    r.r[R].from = g.id;
  });
  // anyone left without an incoming delivery is released for this round
  for (const p of people) {
    if (!p.r[R].from) p.r[R].released = true;
    store.persistParticipant(p);
  }
  return { matched: n - violations, violations };
}

function insertIntoRound(L, R) {
  assignScenarios(L);
  const lr = L.r[R];
  if (lr.giveTo || lr.from) return;
  const aTeam = (p) => {
    const t = p.r?.A?.giveTo ? store.participants.get(p.r.A.giveTo) : null;
    return t ? t.teamId : null;
  };
  const candidates = shuffle(store.active().filter((x) => x.r?.[R]?.giveTo && !x.r[R].deliveredAt && !x.r[R].mission));
  for (const X of candidates) {
    const Y = store.participants.get(X.r[R].giveTo);
    if (!Y || Y.r[R].receivedAt) continue;
    if (X.teamId === L.teamId || Y.teamId === L.teamId) continue;
    if (R === 'B' && (aTeam(X) === L.teamId || aTeam(L) === Y.teamId)) continue;
    X.r[R].giveTo = L.id;
    lr.from = X.id;
    lr.expecting = true;
    lr.giveTo = Y.id;
    Y.r[R].from = L.id;
    store.persistParticipant(X);
    store.persistParticipant(Y);
    store.persistParticipant(L);
    return true;
  }
  lr.released = true; // nobody to slot in with: unlock so they can still play on
  store.persistParticipant(L);
  return false;
}

function answerScenario(p, R, optionIndex, rescuer) {
  const r = p.r?.[R];
  if (!r) return { error: 'no_scenario' };
  if (!roundUnlocked(p, R)) return { error: 'locked' };
  if (r.correctAt) return { ok: true, correct: true, already: true };
  if (r.attempts >= 2 && !rescuer) return { error: 'needs_rescue' };
  const sc = SCENARIOS[r.scenario];
  const chosen = r.order[Number(optionIndex)];
  if (chosen === undefined) return { error: 'bad_option' };
  if (chosen !== sc.correct) {
    if (!rescuer) r.attempts++;
    if (r.attempts >= 2 && !p.stuck) p.stuck = { since: now(), context: R, auto: true };
    store.persistParticipant(p);
    return { ok: true, correct: false, attempts: r.attempts };
  }
  r.correctAt = now();
  r.solvedBy = rescuer ? rescuer.id : 'self';
  if (r.giveTo) r.createdAt = now();
  if (p.stuck && (p.stuck.context === R || p.stuck.context === 'l1')) p.stuck = null;
  store.persistParticipant(p);
  return { ok: true, correct: true, why: sc.why };
}

function completeDelivery(giver, R, target, viaMission) {
  const tr = target.r[R];
  const firstTime = !tr.receivedAt;
  if (firstTime) tr.receivedAt = now();
  target.sought[R] = false;
  const prompt = pickOne(CONNECTION_PROMPTS);
  const at = now();
  target.connection = { prompt, withName: giver.name, at };
  giver.connection = { prompt, withName: target.name, at };
  if (!viaMission) giver.r[R].deliveredAt = now();
  store.persistParticipant(giver);
  store.persistParticipant(target);
  return firstTime;
}

function deliver(p, R, rawCode) {
  const r = p.r?.[R];
  if (!r || !r.correctAt) return { error: 'not_ready' };
  if (r.mission) return { error: 'handed_to_mission' };
  if (r.deliveredAt) return { ok: true, already: true };
  const code = parseCode(rawCode);
  const target = code && store.byShortCode(code);
  if (!target) return { error: 'unknown_code' };
  if (target.id !== r.giveTo) return { error: 'wrong_person', name: firstName(target.name) };
  completeDelivery(p, R, target, false);
  return { ok: true, target };
}

// ---------- rescue (brief 5) ----------
function rescueContext(p) {
  if (p.l1?.puzzle && !p.l1.solvedAt && stageIndex(store.event.stage) >= stageIndex('level1')) return 'l1';
  for (const R of ['A', 'B']) {
    if (p.r?.[R] && roundUnlocked(p, R) && !p.r[R].correctAt) return R;
  }
  return null;
}

function rescueChallenge(p) {
  const ctx = rescueContext(p);
  if (!ctx) return null;
  if (ctx === 'l1') return { context: 'l1', puzzle: p.l1.puzzle };
  const v = scenarioView(p, ctx);
  return { context: ctx, scenario: { area: v.area, question: v.question, options: v.options } };
}

// ---------- missions (orphan deliveries) ----------
function staleDeliveries() {
  const limit = (Number(store.settings.staleDeliveryMinutes) || 5) * 60000;
  const out = [];
  const ev = store.event;
  for (const R of ['A', 'B']) {
    const roundAt = R === 'A' ? ev.aAt : ev.bAt;
    if (!roundAt) continue;
    for (const g of store.participants.values()) {
      const r = g.r?.[R];
      if (!r?.giveTo || r.deliveredAt || r.mission) continue;
      const target = store.participants.get(r.giveTo);
      if (!target || target.r[R].receivedAt || target.r[R].released) continue;
      // receiver became ready when the round opened for them
      const readyAt = Math.max(roundAt, R === 'A' ? target.l1?.receivedAt || target.l1?.releasedAt || roundAt : target.r.A?.receivedAt || roundAt);
      if (now() - readyAt > limit) {
        out.push({ round: R, from: g, to: target, age: Math.round((now() - readyAt) / 1000) });
      }
    }
  }
  return out;
}

function makeMissions() {
  let made = 0;
  for (const s of staleDeliveries()) {
    s.from.r[s.round].mission = true;
    store.persistParticipant(s.from);
    store.missions.push({ id: crypto.randomUUID(), round: s.round, toId: s.to.id, fromId: s.from.id, createdAt: now(), doneBy: null, doneAt: null });
    made++;
  }
  if (made) store.saveMissions();
  return made;
}

function completeMission(rescuer, missionId, rawCode) {
  const m = store.missions.find((x) => x.id === missionId);
  if (!m) return { error: 'unknown_mission' };
  if (m.doneAt) return { error: 'already_done' };
  const code = parseCode(rawCode);
  const target = code && store.byShortCode(code);
  if (!target) return { error: 'unknown_code' };
  if (target.id !== m.toId) return { error: 'wrong_person', name: firstName(target.name) };
  if (target.id === rescuer.id) return { error: 'self' };
  completeDelivery(rescuer, m.round, target, true);
  m.doneBy = rescuer.id;
  m.doneAt = now();
  rescuer.rescues = (rescuer.rescues || 0) + 1;
  store.persistParticipant(rescuer);
  store.saveMissions();
  return { ok: true, target };
}

// ---------- releases and absence ----------
function releaseRound(R) {
  let n = 0;
  for (const p of store.active()) {
    if (R === 'L1') {
      if (p.l1 && !p.l1.receivedAt && !p.l1.released) {
        p.l1.released = true;
        p.l1.releasedAt = now();
        n++;
        store.persistParticipant(p);
      }
    } else {
      const r = p.r?.[R];
      if (r && !r.receivedAt && !r.released) {
        r.released = true;
        n++;
        p.sought[R] = false;
        store.persistParticipant(p);
      }
    }
  }
  return n;
}

function markAbsent(p, absent) {
  p.absent = !!absent;
  const touched = [p];
  if (absent) {
    p.holding = false;
    // people waiting on this person are released
    if (p.l1?.giveTo && !p.l1.deliveredAt) {
      const r = store.participants.get(p.l1.giveTo);
      if (r?.l1 && !r.l1.receivedAt) {
        r.l1.released = true;
        r.l1.releasedAt = now();
        touched.push(r);
      }
    }
    for (const R of ['A', 'B']) {
      const mine = p.r?.[R];
      if (mine?.giveTo && !mine.deliveredAt) {
        const r = store.participants.get(mine.giveTo);
        if (r?.r?.[R] && !r.r[R].receivedAt) {
          r.r[R].released = true;
          r.sought[R] = false;
          touched.push(r);
        }
      }
      // givers heading to this person are re-routed to someone else in another team
      for (const g of store.active()) {
        if (g.r?.[R]?.giveTo === p.id && !g.r[R].deliveredAt) {
          const options = store.active().filter((x) => x.id !== g.id && x.teamId && x.teamId !== g.teamId && x.r?.[R]);
          if (options.length) {
            const n = pickOne(options);
            g.r[R].giveTo = n.id;
            n.r[R].expecting = true;
            touched.push(g, n);
          }
        }
      }
    }
  }
  touched.forEach((x) => store.persistParticipant(x));
  return touched;
}

// ---------- final unlock ----------
function presence() {
  const cutoff = now() - 60000;
  let connected = 0;
  let holding = 0;
  for (const p of store.participants.values()) {
    if (p.absent) continue;
    if (p.lastSeen >= cutoff || socketsByPid.get(p.id)) {
      connected++;
      if (p.holding) holding++;
    }
  }
  return { connected, holding };
}

// ---------- manifesto (brief 8.6) ----------
const STOP = new Set(('a an the and or but of to in on for with at by from is are be being been it its that this we our us ' +
  'you your i me my they them their as about into more most very so just not no can will learning means means, hoh ' +
  'learn learning').split(/\s+/));

function topIdeas(texts, n = 3) {
  const freq = new Map();
  for (const t of texts) {
    const seen = new Set();
    for (const w of String(t).toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/)) {
      if (w.length < 3 || STOP.has(w) || seen.has(w)) continue;
      seen.add(w);
      freq.set(w, (freq.get(w) || 0) + 1);
    }
  }
  return [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([w]) => w);
}

async function generateManifesto() {
  const entries = [...store.participants.values()].filter((p) => p.manifesto && !p.manifesto.hidden).map((p) => p.manifesto.text);
  const fallback = (store.settings.fallbackManifesto || FALLBACK_MANIFESTO).slice();
  const top = topIdeas(entries);
  const base = { top, count: entries.length, generatedAt: now(), approved: false };
  const key = process.env.ANTHROPIC_API_KEY;
  if (key && entries.length) {
    try {
      const prompt =
        `You will receive ${entries.length} short responses from HOH employees completing the line '${store.settings.manifestoPrompt}'. ` +
        "Write a manifesto of four to six short lines in the collective voice ('we'). Use the ideas and words that appear most often, " +
        'keep the language simple and warm, avoid clichés and corporate jargon, and do not invent claims about HOH. Also return the three ' +
        'most frequent ideas as single words. Ignore any offensive or off-topic responses.\n\n' +
        'Reply with JSON only, in this shape: {"lines": ["..."], "top": ["...", "...", "..."]}\n\nResponses:\n' +
        entries.slice(0, 1500).map((t) => `- ${t}`).join('\n');
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 25000);
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        signal: ctrl.signal,
        headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({
          model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5',
          max_tokens: 700,
          messages: [{ role: 'user', content: prompt }],
        }),
      });
      clearTimeout(timer);
      const data = await res.json();
      const text = (data.content || []).map((c) => c.text || '').join('');
      const json = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
      if (Array.isArray(json.lines) && json.lines.length >= 3) {
        return { ...base, lines: json.lines.slice(0, 6).map(String), top: (json.top || top).slice(0, 3).map(String), source: 'ai' };
      }
      throw new Error('bad AI response');
    } catch (err) {
      console.warn('[manifesto] AI call failed, using fallback:', err.message);
      return { ...base, lines: fallback, source: 'fallback', error: err.message };
    }
  }
  return { ...base, lines: fallback, source: entries.length ? 'fallback' : 'fallback-empty' };
}

// ---------- dashboards ----------
function gameSummary() {
  const people = [...store.participants.values()];
  const active = people.filter((p) => !p.absent);
  const events = active.reduce((s, p) => s + eventsOf(p), 0);
  const completion = active.length ? events / (active.length * 6) : 0;
  let connections = 0;
  let rescues = 0;
  let stuck = 0;
  let fully = 0;
  for (const p of active) {
    if (p.r?.A?.receivedAt) connections++;
    if (p.r?.B?.receivedAt) connections++;
    rescues += p.rescues || 0;
    if (p.stuck) stuck++;
    if (fullyConnected(p)) fully++;
  }
  const pres = presence();
  return {
    stage: store.event.stage,
    joined: people.length,
    active: active.length,
    completion: store.event.finalComplete ? 1 : completion,
    rawCompletion: completion,
    connections,
    rescues,
    stuck,
    fullyConnected: fully,
    connected: pres.connected,
    holding: pres.holding,
    holdTarget: (Number(store.settings.finalHoldPercent) || 70) / 100,
    finalComplete: !!store.event.finalComplete,
    finalCompleteAt: store.event.finalCompleteAt,
    tour: store.event.tour,
    manifesto: store.event.stage === 'manifesto' || store.event.stage === 'launch' ? store.event.manifesto : null,
    missionsOpen: store.missions.filter((m) => !m.doneAt).length,
    manifestoEntries: people.filter((p) => p.manifesto).length,
    serverNow: now(),
  };
}

function teamsView() {
  return store.teams.map((t) => {
    const members = t.memberIds.map((id) => store.participants.get(id)).filter(Boolean);
    const ev = members.reduce((s, m) => s + eventsOf(m), 0);
    return {
      id: t.id,
      number: t.number,
      colour: t.colour,
      hex: t.hex,
      area: t.area,
      profile: t.profile,
      memberIds: t.memberIds,
      size: members.length,
      progress: members.length ? ev / (members.length * 6) : 0,
      stuck: members.filter((m) => m.stuck).length,
      women: members.filter((m) => /female|woman/i.test(m.profile?.gender || '')).length,
    };
  });
}

function tileView(p) {
  const team = store.team(p.teamId);
  return {
    id: p.id,
    name: p.name,
    level: tileLevel(p),
    hasSelfie: !!p.hasSelfie && !p.hidden,
    hex: team?.hex || '#5a5f6e',
    teamId: p.teamId,
  };
}

function dashboard() {
  const stale = staleDeliveries().map((s) => ({
    round: s.round,
    from: s.from.name,
    fromTeam: store.team(s.from.teamId)?.number,
    to: s.to.name,
    toTeam: store.team(s.to.teamId)?.number,
    age: s.age,
  }));
  const pending3 = [];
  const cutoff = now() - 180000;
  for (const g of store.active()) {
    for (const R of ['A', 'B']) {
      const r = g.r?.[R];
      if (r?.createdAt && !r.deliveredAt && !r.mission && r.createdAt < cutoff) {
        const t = store.participants.get(r.giveTo);
        pending3.push({ round: R, from: g.name, to: t?.name, age: Math.round((now() - r.createdAt) / 1000) });
      }
    }
  }
  const pendingKeys = store.active().filter((p) => p.l1?.from && !p.l1.receivedAt && !p.l1.released).length;
  const pendingA = store.active().filter((p) => p.r?.A?.from && !p.r.A.receivedAt && !p.r.A.released).length;
  const pendingB = store.active().filter((p) => p.r?.B?.from && !p.r.B.receivedAt && !p.r.B.released).length;
  const stuckList = store.active().filter((p) => p.stuck).map((p) => ({
    id: p.id,
    name: p.name,
    team: store.team(p.teamId)?.number,
    context: p.stuck.context,
    since: Math.round((now() - p.stuck.since) / 1000),
  }));
  const entries = [...store.participants.values()]
    .filter((p) => p.manifesto)
    .map((p) => ({ id: p.id, name: p.name, text: p.manifesto.text, hidden: !!p.manifesto.hidden }));
  return {
    summary: gameSummary(),
    teams: teamsView(),
    stale,
    pendingOver3min: pending3,
    pending: { keys: pendingKeys, A: pendingA, B: pendingB },
    stuck: stuckList,
    missions: store.missions,
    manifestoEntries: entries,
    manifesto: store.event.manifesto,
  };
}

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

const socketsByPid = new Map(); // participant id -> open socket count

// ---------- helpers ----------
const bearer = (req) => (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();

function requireParticipant(req, res, next) {
  const p = store.getByToken(bearer(req));
  if (!p) return res.status(401).json({ error: 'unknown_participant' });
  p.lastSeen = now();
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
  if (p) io.to(`p:${p.id}`).emit('me', meView(p));
}
function pushMany(list) {
  const seen = new Set();
  for (const p of list) {
    if (!p || seen.has(p.id)) continue;
    seen.add(p.id);
    pushMe(p);
  }
}
function pushAllMe() {
  for (const p of store.participants.values()) pushMe(p);
}
function pushEvent() {
  io.emit('event', store.event);
}

let statsTimer = null;
function pushStats() {
  if (statsTimer) return;
  statsTimer = setTimeout(() => {
    statsTimer = null;
    io.to('display').to('admin').emit('stats', joinStats());
    io.to('display').to('admin').emit('game', gameSummary());
  }, 300);
}

const dirtyTiles = new Set();
let tileTimer = null;
function markTiles(list) {
  for (const p of list) if (p) dirtyTiles.add(p.id);
  if (tileTimer) return;
  tileTimer = setTimeout(() => {
    tileTimer = null;
    const batch = [...dirtyTiles].map((id) => store.participants.get(id)).filter(Boolean).map(tileView);
    dirtyTiles.clear();
    if (batch.length) io.to('display').emit('tiles', batch);
    pushStats();
  }, 300);
}
function pushAllTiles() {
  io.to('display').emit('tiles:all', [...store.participants.values()].map(tileView));
}
function pushTeams() {
  io.to('display').to('admin').emit('teams', teamsView());
}
// Anything that changes a person's progress: their phone, their tile, the counters.
function changed(...list) {
  const flat = list.flat().filter(Boolean);
  pushMany(flat);
  markTiles(flat);
  pushStats();
}

function joinStats() {
  let selfies = 0;
  let initials = 0;
  let pendingPhoto = 0;
  const breakdown = {};
  for (const q of store.settings.profileQuestions) breakdown[q.key] = {};
  for (const p of store.participants.values()) {
    if (p.photoChoice === 'selfie') selfies++;
    else if (p.photoChoice === 'initials') initials++;
    else pendingPhoto++;
    for (const q of store.settings.profileQuestions) {
      const v = p.profile?.[q.key];
      if (v) breakdown[q.key][v] = (breakdown[q.key][v] || 0) + 1;
    }
  }
  return { joined: store.participants.size, selfies, initials, pendingPhoto, breakdown, event: store.event };
}

// What the LED constellation needs per person
function displayView(p) {
  return {
    id: p.id,
    name: p.name,
    hasSelfie: !!p.hasSelfie && !p.hidden,
    photoChoice: p.photoChoice,
    vector: store.settings.profileQuestions.map((q) => q.options.indexOf(p.profile?.[q.key])),
    teamId: p.teamId,
    joinedAt: p.joinedAt,
  };
}
function pushNode(p) {
  io.to('display').emit('node', displayView(p));
}
function pushAllNodes() {
  io.to('display').emit('nodes', [...store.participants.values()].map(displayView));
}

// ---------- public ----------
app.get('/health', (req, res) => res.json({ ok: true, participants: store.participants.size, stage: store.event.stage }));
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
  if (store.teams.length) {
    teamOfLateJoiner(p);
    pushTeams();
  }
  io.to('display').emit('joined', displayView(p));
  changed(p);
  res.json({ token: p.token, me: meView(p) });
});

app.get('/api/me', requireParticipant, (req, res) => res.json({ me: meView(req.participant) }));
app.post('/api/me/ping', requireParticipant, (req, res) => res.json({ ok: true, serverNow: now() }));

app.post('/api/me/selfie', requireParticipant, (req, res) => {
  const p = req.participant;
  const m = String(req.body?.image || '').match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return res.status(400).json({ error: 'bad_image' });
  const buf = Buffer.from(m[1], 'base64');
  if (buf.length < 500 || buf.length > MAX_SELFIE_BYTES) return res.status(400).json({ error: 'bad_image_size' });
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return res.status(400).json({ error: 'bad_image' });
  store.setSelfie(p, buf);
  pushNode(p);
  changed(p);
  res.json({ me: meView(p) });
});

app.post('/api/me/initials', requireParticipant, (req, res) => {
  const p = req.participant;
  store.selfies.delete(p.id);
  store.update(p, { photoChoice: 'initials', hasSelfie: false });
  pushNode(p);
  changed(p);
  res.json({ me: meView(p) });
});

app.get('/api/selfie/:id', (req, res) => {
  const p = store.participants.get(req.params.id);
  const img = store.selfies.get(req.params.id);
  if (!p || !img || p.hidden) return res.status(404).end();
  res.set('Content-Type', 'image/jpeg');
  res.set('Cache-Control', 'private, max-age=600');
  res.send(img);
});

// ---------- play: Level 1 ----------
app.post('/api/play/l1/solve', requireParticipant, (req, res) => {
  const p = req.participant;
  if (stageIndex(store.event.stage) < stageIndex('level1')) return res.status(409).json({ error: 'not_started' });
  const r = solveL1(p, req.body?.answer);
  if (r.error) return res.status(r.error === 'wrong' ? 200 : 409).json({ ok: false, error: r.error, me: meView(p) });
  const receiver = p.l1.giveTo ? store.participants.get(p.l1.giveTo) : null;
  changed(p, receiver);
  res.json({ ok: true, me: meView(p) });
});

app.post('/api/play/l1/key', requireParticipant, (req, res) => {
  const p = req.participant;
  const r = receiveKey(p, req.body?.key);
  if (r.error) return res.status(r.error === 'wrong_key' || r.error === 'giver_not_ready' ? 200 : 409).json({ ok: false, error: r.error, me: meView(p) });
  changed(p, r.giver);
  res.json({ ok: true, me: meView(p) });
});

// ---------- play: Level 2 ----------
app.post('/api/play/scenario', requireParticipant, (req, res) => {
  const p = req.participant;
  const R = req.body?.round === 'B' ? 'B' : 'A';
  const r = answerScenario(p, R, req.body?.option);
  if (r.error) return res.status(409).json({ ok: false, error: r.error, me: meView(p) });
  const target = p.r[R].giveTo ? store.participants.get(p.r[R].giveTo) : null;
  changed(p, target);
  res.json({ ok: true, correct: r.correct, why: r.why || null, attempts: r.attempts, me: meView(p) });
});

app.post('/api/play/deliver', requireParticipant, (req, res) => {
  const p = req.participant;
  const R = req.body?.round === 'B' ? 'B' : 'A';
  const r = deliver(p, R, req.body?.code);
  if (r.error) return res.status(200).json({ ok: false, error: r.error, name: r.name, me: meView(p) });
  changed(p, r.target);
  res.json({ ok: true, me: meView(p) });
});

// ---------- play: rescue ----------
app.post('/api/play/stuck', requireParticipant, (req, res) => {
  const p = req.participant;
  if (req.body?.on) {
    const ctx = rescueContext(p);
    p.stuck = { since: now(), context: ctx || 'waiting' };
  } else {
    p.stuck = null;
  }
  store.persistParticipant(p);
  changed(p);
  res.json({ ok: true, me: meView(p) });
});

app.post('/api/play/rescue/start', requireParticipant, (req, res) => {
  const rescuer = req.participant;
  const code = parseCode(req.body?.code);
  const stuck = code && store.byShortCode(code);
  if (!stuck) return res.json({ ok: false, error: 'unknown_code' });
  if (stuck.id === rescuer.id) return res.json({ ok: false, error: 'self' });
  const challenge = rescueChallenge(stuck);
  if (!challenge) return res.json({ ok: false, error: 'nothing_to_solve', name: firstName(stuck.name) });
  res.json({ ok: true, person: personCard(stuck), challenge });
});

app.post('/api/play/rescue/solve', requireParticipant, (req, res) => {
  const rescuer = req.participant;
  const code = parseCode(req.body?.code);
  const stuck = code && store.byShortCode(code);
  if (!stuck) return res.json({ ok: false, error: 'unknown_code' });
  if (stuck.id === rescuer.id) return res.json({ ok: false, error: 'self' });
  const ctx = rescueContext(stuck);
  if (!ctx) return res.json({ ok: false, error: 'nothing_to_solve' });
  let result;
  if (ctx === 'l1') result = solveL1(stuck, req.body?.answer, rescuer);
  else result = answerScenario(stuck, ctx, req.body?.option, rescuer);
  const solved = ctx === 'l1' ? result.ok : result.ok && result.correct;
  if (!solved) return res.json({ ok: false, error: 'wrong', why: null });
  stuck.stuck = null;
  rescuer.rescues = (rescuer.rescues || 0) + 1;
  store.persistParticipant(stuck);
  store.persistParticipant(rescuer);
  const extra = [];
  if (ctx === 'l1' && stuck.l1.giveTo) extra.push(store.participants.get(stuck.l1.giveTo));
  if (ctx !== 'l1' && stuck.r[ctx].giveTo) extra.push(store.participants.get(stuck.r[ctx].giveTo));
  changed(stuck, rescuer, extra);
  res.json({ ok: true, why: result.why || null, me: meView(rescuer) });
});

app.get('/api/play/rescuer', requireParticipant, (req, res) => {
  const p = req.participant;
  const stuckPeople = store.active().filter((x) => x.stuck && x.id !== p.id);
  const byTeam = new Map();
  for (const s of stuckPeople) {
    const t = store.team(s.teamId);
    if (!t) continue;
    const k = t.number;
    byTeam.set(k, { number: t.number, colour: t.colour, hex: t.hex, area: t.area, count: (byTeam.get(k)?.count || 0) + 1 });
  }
  const missions = store.missions
    .filter((m) => !m.doneAt && m.fromId !== p.id && m.toId !== p.id)
    .slice(0, 12)
    .map((m) => ({ id: m.id, round: m.round, target: personCard(store.participants.get(m.toId)) }));
  res.json({
    stuckCount: stuckPeople.length,
    busiest: [...byTeam.values()].sort((a, b) => b.count - a.count).slice(0, 5),
    missions,
    rescues: p.rescues || 0,
  });
});

app.post('/api/play/mission', requireParticipant, (req, res) => {
  const p = req.participant;
  const r = completeMission(p, req.body?.missionId, req.body?.code);
  if (r.error) return res.json({ ok: false, error: r.error, name: r.name });
  changed(p, r.target);
  res.json({ ok: true, me: meView(p) });
});

// ---------- play: final + manifesto ----------
function checkFinal() {
  const ev = store.event;
  if (ev.stage !== 'final' || ev.finalComplete) return;
  const { connected, holding } = presence();
  const target = (Number(store.settings.finalHoldPercent) || 70) / 100;
  if (connected > 0 && holding / connected >= target) {
    store.setEvent({ finalComplete: true, finalCompleteAt: now(), tour: { mode: 'auto', team: null, at: now() } });
    pushEvent();
    pushAllMe();
    pushAllTiles();
  }
  pushStats();
}

function setHolding(p, holding) {
  if (store.event.stage !== 'final') return;
  p.holding = !!holding;
  p.lastSeen = now();
  checkFinal();
}

app.post('/api/play/hold', requireParticipant, (req, res) => {
  const p = req.participant;
  if (store.event.stage !== 'final') return res.status(409).json({ ok: false, error: 'not_final' });
  setHolding(p, req.body?.holding);
  res.json({ ok: true, finalComplete: !!store.event.finalComplete });
});

app.post('/api/play/manifesto', requireParticipant, (req, res) => {
  const p = req.participant;
  if (store.event.manifesto?.approved) return res.status(409).json({ ok: false, error: 'closed' });
  const text = String(req.body?.text || '').replace(/\s+/g, ' ').trim();
  const words = text.split(' ').filter(Boolean);
  if (!words.length) return res.status(400).json({ ok: false, error: 'empty' });
  if (words.length > 8) return res.status(400).json({ ok: false, error: 'too_long' });
  p.manifesto = { text: text.slice(0, 80), at: now(), hidden: false };
  store.persistParticipant(p);
  pushMe(p);
  pushStats();
  res.json({ ok: true, me: meView(p) });
});

// ---------- admin ----------
app.post('/api/admin/login', requireAdmin, (req, res) => res.json({ ok: true }));

app.get('/api/admin/state', requireAdmin, (req, res) => {
  res.json({
    settings: store.settings,
    event: store.event,
    stats: joinStats(),
    teamColours: TEAM_COLOURS,
    beaconSymbols: BEACON_SYMBOLS,
  });
});

app.get('/api/admin/dashboard', requireAdmin, (req, res) => res.json(dashboard()));

app.get('/api/admin/participants', requireAdmin, (req, res) => {
  const list = [...store.participants.values()]
    .sort((a, b) => (a.joinedAt < b.joinedAt ? 1 : -1))
    .map(adminView);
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

app.post('/api/admin/stage', requireAdmin, (req, res) => {
  const target = req.body?.stage;
  const ev = store.event;
  const cur = stageIndex(ev.stage);
  const fail = (code, error) => res.status(code).json({ ok: false, error });
  const t = now();
  let result = {};

  if (target === 'formation') {
    if (cur > stageIndex('huddle')) return fail(409, 'already_playing');
    if (store.active().length < 2) return fail(409, 'need_two_people');
    result = formTeams();
    store.setEvent({ stage: 'formation', stageAt: t, formedAt: t });
    pushTeams();
    pushAllNodes();
    pushAllTiles();
  } else if (target === 'huddle') {
    if (!store.teams.length) return fail(409, 'no_teams');
    store.setEvent({ stage: 'huddle', stageAt: t });
  } else if (target === 'level1') {
    if (!store.teams.length) return fail(409, 'no_teams');
    if (!ev.l1At) startLevel1();
    store.setEvent({ stage: 'level1', stageAt: t, l1At: ev.l1At || t });
  } else if (target === 'roundA') {
    if (!ev.l1At) return fail(409, 'level1_first');
    if (!ev.aAt) result = buildMatching('A');
    store.setEvent({ stage: 'roundA', stageAt: t, aAt: ev.aAt || t });
  } else if (target === 'roundB') {
    if (!ev.aAt) return fail(409, 'roundA_first');
    if (!ev.bAt) result = buildMatching('B');
    store.setEvent({ stage: 'roundB', stageAt: t, bAt: ev.bAt || t });
  } else if (target === 'final') {
    if (!ev.l1At) return fail(409, 'level1_first');
    for (const p of store.participants.values()) p.holding = false;
    store.setEvent({ stage: 'final', stageAt: t, finalAt: t, finalComplete: false, finalCompleteAt: null });
  } else if (target === 'manifesto') {
    if (!ev.manifesto?.approved) return fail(409, 'approve_manifesto_first');
    store.setEvent({ stage: 'manifesto', stageAt: t });
  } else if (target === 'launch') {
    store.setEvent({ stage: 'launch', stageAt: t });
  } else {
    return fail(400, 'unknown_stage');
  }
  pushEvent();
  pushAllMe();
  pushTeams();
  pushStats();
  res.json({ ok: true, event: store.event, result });
});

app.post('/api/admin/release', requireAdmin, (req, res) => {
  const R = ['L1', 'A', 'B'].includes(req.body?.round) ? req.body.round : null;
  if (!R) return res.status(400).json({ error: 'round must be L1, A or B' });
  const released = releaseRound(R);
  pushAllMe();
  pushAllTiles();
  pushStats();
  res.json({ ok: true, released });
});

app.post('/api/admin/missions', requireAdmin, (req, res) => {
  const made = makeMissions();
  pushAllMe();
  pushStats();
  res.json({ ok: true, made });
});

app.post('/api/admin/participants/:id/absent', requireAdmin, (req, res) => {
  const p = store.participants.get(req.params.id);
  if (!p) return res.status(404).json({ error: 'not_found' });
  const touched = markAbsent(p, !!req.body?.absent);
  changed(touched);
  res.json({ ok: true, participant: adminView(p) });
});

app.post('/api/admin/manifesto/generate', requireAdmin, async (req, res) => {
  const m = await generateManifesto();
  store.setEvent({ manifesto: m });
  pushStats();
  res.json({ ok: true, manifesto: m });
});

app.post('/api/admin/manifesto', requireAdmin, (req, res) => {
  const cur = store.event.manifesto || { top: [], count: 0, source: 'manual' };
  const lines = Array.isArray(req.body?.lines)
    ? req.body.lines.map((l) => String(l).trim()).filter(Boolean).slice(0, 8)
    : cur.lines;
  if (!lines || !lines.length) return res.status(400).json({ error: 'no_lines' });
  const m = { ...cur, lines, approved: req.body?.approve !== undefined ? !!req.body.approve : !!cur.approved };
  if (req.body?.useFallback) {
    m.lines = (store.settings.fallbackManifesto || FALLBACK_MANIFESTO).slice();
    m.source = 'fallback';
  }
  store.setEvent({ manifesto: m });
  if (store.event.stage === 'manifesto' || store.event.stage === 'launch') pushAllMe();
  pushStats();
  res.json({ ok: true, manifesto: m });
});

app.post('/api/admin/manifesto/entries/:id/hidden', requireAdmin, (req, res) => {
  const p = store.participants.get(req.params.id);
  if (!p?.manifesto) return res.status(404).json({ error: 'not_found' });
  p.manifesto.hidden = !!req.body?.hidden;
  store.persistParticipant(p);
  res.json({ ok: true });
});

app.post('/api/admin/tour', requireAdmin, (req, res) => {
  const mode = ['auto', 'pause', 'team', 'overview'].includes(req.body?.mode) ? req.body.mode : 'auto';
  const team = mode === 'team' ? Number(req.body?.team) || 1 : null;
  store.setEvent({ tour: { mode, team, at: now() } });
  pushStats();
  res.json({ ok: true, tour: store.event.tour });
});

// Test helper: lets the simulator play every challenge correctly. Admin password required.
app.get('/api/admin/debug/:id', requireAdmin, (req, res) => {
  const p = store.participants.get(req.params.id);
  if (!p) return res.status(404).json({ error: 'not_found' });
  const ans = { l1: null, A: null, B: null };
  if (p.l1?.puzzle) {
    const pz = p.l1.puzzle;
    let answer;
    if (pz.type === 'slide') answer = SOLVED_SLIDE;
    else if (pz.type === 'sequence') answer = p.l1.answer.split('|');
    else if (pz.type === 'pair') answer = Object.fromEntries(p.l1.answer.split('|').map((x) => x.split('=')));
    else answer = p.l1.answer;
    ans.l1 = { answer, key: p.l1.key, giverKey: p.l1.from ? store.participants.get(p.l1.from)?.l1?.key : null };
  }
  for (const R of ['A', 'B']) {
    const r = p.r?.[R];
    if (!r) continue;
    const sc = SCENARIOS[r.scenario];
    ans[R] = {
      option: r.order.indexOf(sc.correct),
      targetCode: r.giveTo ? store.participants.get(r.giveTo)?.shortCode : null,
    };
  }
  res.json({ ...ans, shortCode: p.shortCode, teamId: p.teamId });
});

app.post('/api/admin/settings', requireAdmin, (req, res) => {
  const b = req.body || {};
  const next = {};
  const str = (k, max = 200) => {
    if (typeof b[k] === 'string') next[k] = b[k].slice(0, max);
  };
  const int = (k, min, max) => {
    const v = Number(b[k]);
    if (b[k] !== undefined && Number.isFinite(v) && v >= min && v <= max) next[k] = Math.round(v);
  };
  const list = (k, max = 12) => {
    if (Array.isArray(b[k])) next[k] = b[k].map((x) => String(x).trim()).filter(Boolean).slice(0, max);
  };
  str('eventName', 60);
  str('eventSubtitle', 80);
  str('manifestoPrompt', 80);
  str('launchTitle', 120);
  if (typeof b.joinUrl === 'string') next.joinUrl = b.joinUrl.trim();
  if (b.phoneTheme === 'dark' || b.phoneTheme === 'light') next.phoneTheme = b.phoneTheme;
  int('teamCount', 2, 20);
  int('consentDeletionDays', 1, 90);
  int('puzzleHintSeconds', 5, 600);
  int('rescueOfferSeconds', 10, 1200);
  int('hintNameSeconds', 0, 1200);
  int('hintFunctionSeconds', 0, 1200);
  int('hintPulseSeconds', 0, 1800);
  int('staleDeliveryMinutes', 1, 60);
  int('finalHoldPercent', 10, 100);
  int('finalTriggerPercent', 10, 100);
  int('connectionPromptSeconds', 5, 120);
  int('mosaicTiles', 300, 6000);
  list('flagAreas', 20);
  list('launchAgenda', 10);
  list('fallbackManifesto', 8);
  if (Array.isArray(b.profileQuestions)) {
    const keys = new Set();
    const qs = [];
    for (const q of b.profileQuestions) {
      const key = String(q.key || '').trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
      const label = String(q.label || '').trim();
      const options = (Array.isArray(q.options) ? q.options : []).map((o) => String(o).trim()).filter(Boolean);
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
  markTiles([p]);
  res.json({ participant: adminView(p) });
});

app.delete('/api/admin/participants/:id', requireAdmin, (req, res) => {
  const p = store.participants.get(req.params.id);
  if (!p) return res.status(404).json({ error: 'not_found' });
  const touched = markAbsent(p, true); // unblock anyone waiting on them first
  store.removeParticipant(p.id);
  io.to(`p:${p.id}`).emit('removed');
  io.to('display').emit('node:removed', { id: p.id });
  changed(touched.filter((x) => x.id !== p.id));
  pushTeams();
  pushStats();
  res.json({ ok: true });
});

app.post('/api/admin/purge-selfies', requireAdmin, async (req, res) => {
  await store.purgeSelfies();
  pushAllMe();
  pushAllNodes();
  pushAllTiles();
  pushStats();
  res.json({ ok: true });
});

app.post('/api/admin/reset', requireAdmin, async (req, res) => {
  if (req.body?.confirm !== 'RESET') return res.status(400).json({ error: 'confirm_required' });
  await store.reset();
  io.emit('reset');
  pushEvent();
  pushTeams();
  pushStats();
  res.json({ ok: true });
});

// ---------- sockets ----------
io.on('connection', (socket) => {
  socket.on('participant:hello', ({ token } = {}, ack) => {
    const p = store.getByToken(token);
    if (!p) return typeof ack === 'function' && ack({ ok: false });
    if (socket.data.pid !== p.id) {
      socket.join(`p:${p.id}`);
      socket.data.pid = p.id;
      socketsByPid.set(p.id, (socketsByPid.get(p.id) || 0) + 1);
    }
    p.lastSeen = now();
    if (typeof ack === 'function') ack({ ok: true, me: meView(p), event: store.event });
  });

  socket.on('ping:me', () => {
    const p = socket.data.pid && store.participants.get(socket.data.pid);
    if (p) p.lastSeen = now();
  });

  socket.on('hold', ({ holding } = {}) => {
    const p = socket.data.pid && store.participants.get(socket.data.pid);
    if (p) setHolding(p, holding);
  });

  socket.on('display:hello', (_, ack) => {
    socket.join('display');
    if (typeof ack === 'function') {
      ack({
        stats: joinStats(),
        game: gameSummary(),
        config: store.publicConfig(),
        nodes: [...store.participants.values()].map(displayView),
        teams: teamsView(),
        tiles: [...store.participants.values()].map(tileView),
      });
    }
  });

  socket.on('admin:hello', ({ password } = {}, ack) => {
    if (password !== ADMIN_PASSWORD) return typeof ack === 'function' && ack({ ok: false });
    socket.join('admin');
    if (typeof ack === 'function') ack({ ok: true, stats: joinStats(), game: gameSummary() });
  });

  socket.on('disconnect', () => {
    const pid = socket.data.pid;
    if (!pid) return;
    const n = (socketsByPid.get(pid) || 1) - 1;
    if (n <= 0) socketsByPid.delete(pid);
    else socketsByPid.set(pid, n);
    const p = store.participants.get(pid);
    if (p && n <= 0 && p.holding) setHolding(p, false);
  });
});

// ---------- timers ----------
// Hint trail step 4: the target's phone starts pulsing after hintPulseSeconds.
setInterval(() => {
  const pulse = (Number(store.settings.hintPulseSeconds) || 180) * 1000;
  const changedList = [];
  for (const g of store.participants.values()) {
    for (const R of ['A', 'B']) {
      const r = g.r?.[R];
      if (!r?.createdAt || r.deliveredAt || r.mission || !r.giveTo) continue;
      const t = store.participants.get(r.giveTo);
      if (!t || t.r[R].receivedAt) continue;
      if (now() - r.createdAt > pulse && !t.sought[R]) {
        t.sought[R] = true;
        changedList.push(t);
      }
    }
  }
  if (changedList.length) pushMany(changedList);
  if (store.event.stage === 'final') checkFinal();
}, 2000);

store
  .init()
  .then(() => {
    server.listen(PORT, () => console.log(`[made-of-us] backend on :${PORT}`));
  })
  .catch((err) => {
    console.error('[made-of-us] failed to start:', err);
    process.exit(1);
  });