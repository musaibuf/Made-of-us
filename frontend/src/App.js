// MADE OF US: single-file frontend (phone app, LED display, facilitator console)
//   /                 participant phone app
//   /?view=led        LED display
//   /?view=console    facilitator console
// Set REACT_APP_BACKEND_URL in .env (default http://localhost:4000)

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { QRCodeSVG } from 'qrcode.react';
import {
  Activity,
  Anchor,
  Apple,
  ArrowLeft,
  ArrowRight,
  Bell,
  Bike,
  Bird,
  Camera,
  Car,
  Cat,
  Check,
  Cherry,
  Circle,
  Clock,
  Cloud,
  Coffee,
  Compass,
  Crown,
  Diamond,
  Dog,
  DoorClosed,
  DoorOpen,
  Droplet,
  ExternalLink,
  Eye,
  EyeOff,
  Feather,
  Fish,
  Flame,
  Flower2,
  Gift,
  Globe,
  Heart,
  Image as ImageIcon,
  ImageOff,
  Key,
  Leaf,
  Lightbulb,
  Loader2,
  LogOut,
  Maximize,
  Minimize,
  Monitor,
  Moon,
  Mountain,
  Music,
  Plane,
  Plus,
  Puzzle,
  QrCode,
  Rabbit,
  RefreshCw,
  Rocket,
  Sailboat,
  Save,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  Smartphone,
  Snowflake,
  Sprout,
  Square,
  Star,
  Sun,
  Trash2,
  TreePine,
  Triangle,
  Trophy,
  Turtle,
  Umbrella,
  UserRound,
  Users,
  Waves,
  WifiOff,
  Zap,
} from 'lucide-react';

// ============================== lib/api.js ==============================
const BACKEND = (process.env.REACT_APP_BACKEND_URL || 'http://localhost:4000').replace(/\/$/, '');

class ApiError extends Error {
  constructor(status, body) {
    super(body?.error || `HTTP ${status}`);
    this.status = status;
    this.body = body;
  }
}

async function api(path, { method = 'GET', body, token, admin, retries = 2 } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (admin) headers['x-admin-password'] = admin;
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(`${BACKEND}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new ApiError(res.status, data);
      return data;
    } catch (err) {
      lastErr = err;
      // Only retry network failures and 5xx, never 4xx.
      if (err instanceof ApiError && err.status < 500) throw err;
      await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
    }
  }
  throw lastErr;
}

const selfieUrl = (id) => `${BACKEND}/api/selfie/${id}`;

// ============================== lib/socket.js ==============================
let socket = null;

function getSocket() {
  if (!socket) {
    socket = io(BACKEND, {
      reconnection: true,
      reconnectionDelay: 800,
      reconnectionDelayMax: 5000,
      timeout: 15000,
    });
  }
  return socket;
}

// ============================== lib/storage.js ==============================
// Browser storage can be unavailable (private mode, some in-app browsers).
// Fall back to memory so the app never crashes.
const memory = {};

const store = {
  get(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return memory[key] ?? null;
    }
  },
  set(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      memory[key] = value;
    }
  },
  remove(key) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      delete memory[key];
    }
  },
};

const session = {
  get(key) {
    try {
      return window.sessionStorage.getItem(key);
    } catch {
      return memory[`s:${key}`] ?? null;
    }
  },
  set(key, value) {
    try {
      window.sessionStorage.setItem(key, value);
    } catch {
      memory[`s:${key}`] = value;
    }
  },
  remove(key) {
    try {
      window.sessionStorage.removeItem(key);
    } catch {
      delete memory[`s:${key}`];
    }
  },
};

// ============================== lib/image.js ==============================
// Centre-crops a photo to a square and compresses it to 256 x 256 JPEG on the phone.
// Target is about 20 KB. Quality steps down if the result is too large.

const SIZE = 256;
const MAX_BYTES = 60 * 1024;

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read that photo'));
    };
    img.src = url;
  });
}

const bytesOf = (dataUrl) => Math.ceil(((dataUrl.length - dataUrl.indexOf(',') - 1) * 3) / 4);

async function processSelfie(file) {
  const img = await loadImage(file); // modern browsers apply EXIF orientation here
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const side = Math.min(w, h);
  // Bias the crop slightly upward on portrait photos so faces stay centred.
  const sx = (w - side) / 2;
  const sy = h > w ? Math.max(0, (h - side) * 0.35) : (h - side) / 2;

  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, side, side, 0, 0, SIZE, SIZE);

  let quality = 0.8;
  let out = canvas.toDataURL('image/jpeg', quality);
  while (bytesOf(out) > MAX_BYTES && quality > 0.4) {
    quality -= 0.1;
    out = canvas.toDataURL('image/jpeg', quality);
  }
  return out;
}

function initialsOf(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  const first = parts[0][0] || '';
  const last = parts.length > 1 ? parts[parts.length - 1][0] : '';
  return (first + last).toUpperCase();
}

// ============================== components/beaconSymbols.js ==============================
// Keys must match backend/src/config.js BEACON_SYMBOLS. Labels are what people say aloud.
const BEACON_SYMBOLS = {
  star: { Icon: Star, label: 'Star' },
  moon: { Icon: Moon, label: 'Crescent' },
  sun: { Icon: Sun, label: 'Sun' },
  heart: { Icon: Heart, label: 'Heart' },
  diamond: { Icon: Diamond, label: 'Diamond' },
  triangle: { Icon: Triangle, label: 'Triangle' },
  circle: { Icon: Circle, label: 'Circle' },
  square: { Icon: Square, label: 'Square' },
  cloud: { Icon: Cloud, label: 'Cloud' },
  bolt: { Icon: Zap, label: 'Lightning' },
  leaf: { Icon: Leaf, label: 'Leaf' },
  flower: { Icon: Flower2, label: 'Flower' },
  anchor: { Icon: Anchor, label: 'Anchor' },
  feather: { Icon: Feather, label: 'Feather' },
  key: { Icon: Key, label: 'Key' },
  crown: { Icon: Crown, label: 'Crown' },
  flame: { Icon: Flame, label: 'Flame' },
  droplet: { Icon: Droplet, label: 'Drop' },
  snowflake: { Icon: Snowflake, label: 'Snowflake' },
  music: { Icon: Music, label: 'Music note' },
  bell: { Icon: Bell, label: 'Bell' },
  umbrella: { Icon: Umbrella, label: 'Umbrella' },
  rocket: { Icon: Rocket, label: 'Rocket' },
  compass: { Icon: Compass, label: 'Compass' },
  globe: { Icon: Globe, label: 'Globe' },
  shield: { Icon: Shield, label: 'Shield' },
  bird: { Icon: Bird, label: 'Bird' },
  fish: { Icon: Fish, label: 'Fish' },
  mountain: { Icon: Mountain, label: 'Mountain' },
  tree: { Icon: TreePine, label: 'Tree' },
  sprout: { Icon: Sprout, label: 'Sprout' },
  waves: { Icon: Waves, label: 'Waves' },
  plane: { Icon: Plane, label: 'Plane' },
  car: { Icon: Car, label: 'Car' },
  bike: { Icon: Bike, label: 'Bicycle' },
  boat: { Icon: Sailboat, label: 'Boat' },
  trophy: { Icon: Trophy, label: 'Trophy' },
  gift: { Icon: Gift, label: 'Gift' },
  camera: { Icon: Camera, label: 'Camera' },
  bulb: { Icon: Lightbulb, label: 'Light bulb' },
  puzzle: { Icon: Puzzle, label: 'Puzzle piece' },
  cat: { Icon: Cat, label: 'Cat' },
  dog: { Icon: Dog, label: 'Dog' },
  rabbit: { Icon: Rabbit, label: 'Rabbit' },
  turtle: { Icon: Turtle, label: 'Turtle' },
  apple: { Icon: Apple, label: 'Apple' },
  cherry: { Icon: Cherry, label: 'Cherry' },
  cup: { Icon: Coffee, label: 'Cup' },
};

// ============================== components/Beacon.js ==============================
// beacon = { teamNumber, colour, hex, symbol }
// Team number is the primary cue (colour-blind safe), colour and symbol are secondary.
function Beacon({ beacon, size = 'large' }) {
  if (!beacon) return null;
  const sym = BEACON_SYMBOLS[beacon.symbol];
  const Icon = sym?.Icon;
  return (
    <div className={`beacon beacon-${size}`} style={{ '--team': beacon.hex }}>
      <div className="beacon-tile">
        {Icon && <Icon strokeWidth={2.4} className="beacon-icon" aria-hidden />}
      </div>
      <div className="beacon-meta">
        <div className="beacon-team">Team {beacon.teamNumber}</div>
        <div className="beacon-desc">
          {beacon.colour} {sym?.label}
        </div>
      </div>
    </div>
  );
}

// ============================== participant/screens.js ==============================
// ---------- shared ----------
function Brand({ config }) {
  return (
    <div className="brand">
      <img src="/logo.png" alt="Carnelian" className="brand-logo" />
      <div className="brand-name">{config?.eventName || 'MADE OF US'}</div>
      {config?.eventSubtitle && <div className="brand-sub">{config.eventSubtitle}</div>}
    </div>
  );
}

function Progress({ at, of }) {
  return (
    <div className="progress" aria-label={`Step ${at} of ${of}`}>
      {Array.from({ length: of }).map((_, i) => (
        <span key={i} className={i < at ? 'on' : ''} />
      ))}
    </div>
  );
}

function ErrorLine({ text }) {
  if (!text) return null;
  return (
    <div className="error-line" role="alert">
      {text}
    </div>
  );
}

function ConnectionBanner() {
  return (
    <div className="conn-banner" role="status">
      <WifiOff size={18} aria-hidden /> Reconnecting. Keep this page open.
    </div>
  );
}

function LoadingScreen({ error }) {
  return (
    <div className="screen center">
      <Brand />
      {error ? (
        <>
          <ErrorLine text={error} />
          <button className="btn primary" onClick={() => window.location.reload()}>
            <RefreshCw size={20} aria-hidden /> Try again
          </button>
        </>
      ) : (
        <Loader2 className="spin muted" size={40} aria-label="Loading" />
      )}
    </div>
  );
}

function ClosedScreen({ config }) {
  return (
    <div className="screen center">
      <Brand config={config} />
      <div className="icon-bubble">
        <Clock size={36} aria-hidden />
      </div>
      <h1>Joining opens soon</h1>
      <p className="lead">Stay on this page. It will open by itself when we are ready.</p>
    </div>
  );
}

// ---------- join ----------
function NameScreen({ config, name, setName, progress, onNext }) {
  const valid = name.trim().length >= 2;
  return (
    <form
      className="screen"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) onNext();
      }}
    >
      <Brand config={config} />
      <Progress {...progress} />
      <h1>Welcome. What is your name?</h1>
      <p className="lead">This is how your teammates will find you.</p>
      <input
        className="text-input"
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="First and last name"
        autoComplete="name"
        autoCapitalize="words"
        maxLength={40}
        enterKeyHint="next"
      />
      <div className="spacer" />
      <button className="btn primary" type="submit" disabled={!valid}>
        Continue <ArrowRight size={20} aria-hidden />
      </button>
    </form>
  );
}

function ProfileScreen({ question, value, progress, busy, error, onAnswer, onBack }) {
  if (!question) return null;
  return (
    <div className="screen">
      <div className="topbar">
        <button className="icon-btn" onClick={onBack} disabled={busy} aria-label="Back">
          <ArrowLeft size={24} />
        </button>
        <Progress {...progress} />
      </div>
      <h1>{question.label}</h1>
      <ErrorLine text={error} />
      <div className={`options ${question.options.length > 6 ? 'grid' : ''}`}>
        {question.options.map((opt) => (
          <button
            key={opt}
            className={`option ${value === opt ? 'selected' : ''}`}
            onClick={() => onAnswer(opt)}
            disabled={busy}
          >
            <span>{opt}</span>
            {value === opt && <Check size={22} aria-hidden />}
          </button>
        ))}
      </div>
      {busy && (
        <div className="busy-line">
          <Loader2 className="spin" size={20} aria-hidden /> Saving
        </div>
      )}
    </div>
  );
}

// ---------- photo ----------
function ConsentScreen({ config, me, busy, error, progress, canCancel, onCancel, onSelfie, onInitials }) {
  return (
    <div className="screen">
      <div className="topbar">
        {canCancel ? (
          <button className="icon-btn" onClick={onCancel} disabled={busy} aria-label="Back">
            <ArrowLeft size={24} />
          </button>
        ) : (
          <span />
        )}
        <Progress {...progress} />
      </div>
      <h1>Be part of the picture, {me.name.split(' ')[0]}</h1>
      <p className="lead">
        Today we will build the HOH logo on the big screen out of everyone's faces. Your selfie becomes one tile.
      </p>
      <div className="consent-box">
        <ShieldCheck size={24} aria-hidden />
        <div>
          Your photo is used only for today's mosaic and is deleted within {config.consentDeletionDays} days. No face
          recognition. You can choose initials instead.
        </div>
      </div>
      <ErrorLine text={error} />
      <div className="spacer" />
      <button className="btn primary" onClick={onSelfie} disabled={busy}>
        <Camera size={22} aria-hidden /> Take my selfie
      </button>
      <button className="btn secondary" onClick={onInitials} disabled={busy}>
        {busy ? <Loader2 className="spin" size={20} aria-hidden /> : <UserRound size={20} aria-hidden />} Use my
        initials instead
      </button>
    </div>
  );
}

function SelfieScreen({ busy, error, setError, progress, onUpload, onInitials, onBack }) {
  const inputRef = useRef(null);
  const [preview, setPreview] = useState(null);
  const [processing, setProcessing] = useState(false);

  async function onFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setProcessing(true);
    setError('');
    try {
      setPreview(await processSelfie(file));
    } catch {
      setError('That photo did not work. Please try again.');
    } finally {
      setProcessing(false);
    }
  }

  const openCamera = () => inputRef.current?.click();

  return (
    <div className="screen">
      <div className="topbar">
        <button className="icon-btn" onClick={onBack} disabled={busy} aria-label="Back">
          <ArrowLeft size={24} />
        </button>
        <Progress {...progress} />
      </div>
      <h1>{preview ? 'Looking good?' : 'Smile'}</h1>
      <p className="lead">{preview ? 'This is your tile in the logo.' : 'Face the camera in good light. Head and shoulders.'}</p>

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        capture="user"
        className="visually-hidden"
        onChange={onFile}
      />

      <button className="selfie-frame" onClick={openCamera} disabled={busy || processing} aria-label="Open camera">
        {processing ? (
          <Loader2 className="spin muted" size={44} aria-hidden />
        ) : preview ? (
          <img src={preview} alt="Your selfie" />
        ) : (
          <Camera size={56} className="muted" aria-hidden />
        )}
      </button>

      <ErrorLine text={error} />
      <div className="spacer" />
      {preview ? (
        <>
          <button className="btn primary" onClick={() => onUpload(preview)} disabled={busy}>
            {busy ? <Loader2 className="spin" size={20} aria-hidden /> : <Check size={22} aria-hidden />} Use this photo
          </button>
          <button className="btn secondary" onClick={openCamera} disabled={busy}>
            <RefreshCw size={20} aria-hidden /> Retake
          </button>
        </>
      ) : (
        <>
          <button className="btn primary" onClick={openCamera} disabled={processing}>
            <Camera size={22} aria-hidden /> Open camera
          </button>
          <button className="btn ghost" onClick={onInitials} disabled={busy}>
            <ImageOff size={20} aria-hidden /> Use my initials instead
          </button>
        </>
      )}
    </div>
  );
}

// ---------- home card ----------
function useWakeLock(active) {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return undefined;
    let lock = null;
    let released = false;
    const request = async () => {
      try {
        lock = await navigator.wakeLock.request('screen');
      } catch {
        /* not allowed, ignore */
      }
    };
    const onVisible = () => document.visibilityState === 'visible' && !released && request();
    request();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      released = true;
      document.removeEventListener('visibilitychange', onVisible);
      lock?.release?.().catch(() => {});
    };
  }, [active]);
}

function HomeCard({ config, me, localSelfie, onChangePhoto }) {
  useWakeLock(true);
  const teamsReady = !!me.beacon;
  const [imgFailed, setImgFailed] = useState(false);
  const tileSrc = localSelfie || (me.hasSelfie && !imgFailed ? selfieUrl(me.id) : null);

  return (
    <div className="screen home">
      <div className="home-top">
        {teamsReady ? (
          <Beacon beacon={me.beacon} />
        ) : (
          <div className="beacon-placeholder">
            <Users size={30} aria-hidden />
            <div>
              <strong>Your team appears here</strong>
              <span>Teams are formed live in a few minutes</span>
            </div>
          </div>
        )}
      </div>

      <div className="home-identity">
        <div className="mini-tile">
          {tileSrc ? (
            <img src={tileSrc} alt="" onError={() => setImgFailed(true)} />
          ) : (
            <span>{initialsOf(me.name)}</span>
          )}
        </div>
        <div className="home-name">
          <div className="name">{me.name}</div>
          {!teamsReady && (
            <button className="link-btn" onClick={onChangePhoto}>
              Change photo
            </button>
          )}
        </div>
      </div>

      <div className="qr-card">
        <QRCodeSVG value={`MOU-${me.shortCode}`} size={512} level="M" className="qr" marginSize={1} />
        <div className="short-code" aria-label={`Your code ${me.shortCode.split('').join(' ')}`}>
          {me.shortCode.split('').map((d, i) => (
            <span key={i}>{d}</span>
          ))}
        </div>
        <div className="qr-hint">Your code. Others scan this to reach you.</div>
      </div>

      <div className="status-strip">
        {teamsReady ? <Check size={18} aria-hidden /> : <Loader2 className="spin" size={18} aria-hidden />}
        {teamsReady ? 'Head to your team flag' : 'You are in. Keep this screen open.'}
      </div>
    </div>
  );
}

// ============================== participant/ParticipantApp.js ==============================
const TOKEN_KEY = 'mou_token';

function ParticipantApp() {
  const [config, setConfig] = useState(null);
  const [token, setToken] = useState(() => store.get(TOKEN_KEY));
  const [me, setMe] = useState(null);
  const [booting, setBooting] = useState(true);
  const [online, setOnline] = useState(true);

  // Draft before the participant exists on the server
  const [name, setName] = useState('');
  const [answers, setAnswers] = useState({});
  const [step, setStep] = useState('name'); // name | q:<index>
  const [photoStep, setPhotoStep] = useState('consent'); // consent | camera
  const [editingPhoto, setEditingPhoto] = useState(false);
  const [localSelfie, setLocalSelfie] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const tokenRef = useRef(token);
  tokenRef.current = token;

  const forget = useCallback(() => {
    store.remove(TOKEN_KEY);
    setToken(null);
    setMe(null);
    setName('');
    setAnswers({});
    setStep('name');
    setPhotoStep('consent');
    setEditingPhoto(false);
    setLocalSelfie(null);
  }, []);

  // Boot: config plus resume an existing session
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const cfg = await api('/api/config', { retries: 5 });
        if (cancelled) return;
        setConfig(cfg);
        if (tokenRef.current) {
          try {
            const { me: m } = await api('/api/me', { token: tokenRef.current });
            if (!cancelled) setMe(m);
          } catch (err) {
            if (err instanceof ApiError && err.status === 401) forget();
          }
        }
      } catch {
        if (!cancelled) setError('We could not reach the server. Check your Wi-Fi and refresh.');
      } finally {
        if (!cancelled) setBooting(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [forget]);

  // Realtime
  useEffect(() => {
    const socket = getSocket();
    const hello = () => {
      setOnline(true);
      if (tokenRef.current) {
        socket.emit('participant:hello', { token: tokenRef.current }, (res) => {
          if (res?.ok) {
            setMe(res.me);
            setConfig((c) => (c ? { ...c, event: res.event } : c));
          }
        });
      }
    };
    const onDisconnect = () => setOnline(false);
    const onEvent = (event) => setConfig((c) => (c ? { ...c, event } : c));
    const onConfig = (cfg) => setConfig(cfg);
    const onMe = (m) => setMe(m);
    socket.on('connect', hello);
    socket.on('disconnect', onDisconnect);
    socket.on('event', onEvent);
    socket.on('config', onConfig);
    socket.on('me', onMe);
    socket.on('reset', forget);
    socket.on('removed', forget);
    if (socket.connected) hello();
    return () => {
      socket.off('connect', hello);
      socket.off('disconnect', onDisconnect);
      socket.off('event', onEvent);
      socket.off('config', onConfig);
      socket.off('me', onMe);
      socket.off('reset', forget);
      socket.off('removed', forget);
    };
  }, [forget]);

  // Register on the socket as soon as a token exists
  useEffect(() => {
    if (!token) return;
    const socket = getSocket();
    if (socket.connected) {
      socket.emit('participant:hello', { token }, (res) => res?.ok && setMe(res.me));
    }
  }, [token]);

  const questions = config?.profileQuestions || [];
  const totalSteps = questions.length + 2; // name + questions + photo

  async function submitJoin(finalAnswers) {
    setBusy(true);
    setError('');
    try {
      const res = await api('/api/join', { method: 'POST', body: { name, profile: finalAnswers } });
      store.set(TOKEN_KEY, res.token);
      setToken(res.token);
      setMe(res.me);
    } catch (err) {
      if (err instanceof ApiError && err.body?.error === 'join_closed') {
        setConfig((c) => ({ ...c, event: { ...c.event, joinOpen: false } }));
      } else if (err instanceof ApiError && err.body?.error === 'profile_incomplete') {
        // Questions changed on the console mid-join: refresh and restart questions.
        const cfg = await api('/api/config').catch(() => null);
        if (cfg) setConfig(cfg);
        setAnswers({});
        setStep('q:0');
        setError('The questions were just updated. Please answer them again.');
      } else {
        setError('Something went wrong. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  }

  function answer(index, value) {
    const q = questions[index];
    const next = { ...answers, [q.key]: value };
    setAnswers(next);
    if (index + 1 < questions.length) {
      setTimeout(() => setStep(`q:${index + 1}`), 140);
    } else {
      submitJoin(next);
    }
  }

  async function chooseInitials() {
    setBusy(true);
    setError('');
    try {
      const res = await api('/api/me/initials', { method: 'POST', token });
      setMe(res.me);
      setLocalSelfie(null);
      setEditingPhoto(false);
      setPhotoStep('consent');
    } catch {
      setError('Could not save that. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function uploadSelfie(dataUrl) {
    setBusy(true);
    setError('');
    try {
      const res = await api('/api/me/selfie', { method: 'POST', token, body: { image: dataUrl }, retries: 3 });
      setMe(res.me);
      setLocalSelfie(dataUrl);
      setEditingPhoto(false);
      setPhotoStep('consent');
    } catch {
      setError('Upload failed. Check your connection and tap again.');
    } finally {
      setBusy(false);
    }
  }

  // ---------- render ----------
  let screen;
  if (booting || !config) {
    screen = <LoadingScreen error={error} />;
  } else if (!me) {
    if (!config.event.joinOpen) {
      screen = <ClosedScreen config={config} />;
    } else if (step === 'name') {
      screen = (
        <NameScreen
          config={config}
          name={name}
          setName={setName}
          progress={{ at: 1, of: totalSteps }}
          onNext={() => setStep('q:0')}
        />
      );
    } else {
      const index = Number(step.split(':')[1]) || 0;
      screen = (
        <ProfileScreen
          question={questions[index]}
          value={answers[questions[index]?.key]}
          progress={{ at: index + 2, of: totalSteps }}
          busy={busy}
          error={error}
          onAnswer={(v) => answer(index, v)}
          onBack={() => setStep(index === 0 ? 'name' : `q:${index - 1}`)}
        />
      );
    }
  } else if (!me.photoChoice || editingPhoto) {
    const progress = { at: totalSteps, of: totalSteps };
    screen =
      photoStep === 'camera' ? (
        <SelfieScreen
          busy={busy}
          error={error}
          setError={setError}
          progress={progress}
          onUpload={uploadSelfie}
          onInitials={chooseInitials}
          onBack={() => setPhotoStep('consent')}
        />
      ) : (
        <ConsentScreen
          config={config}
          me={me}
          busy={busy}
          error={error}
          progress={progress}
          canCancel={editingPhoto}
          onCancel={() => setEditingPhoto(false)}
          onSelfie={() => {
            setError('');
            setPhotoStep('camera');
          }}
          onInitials={chooseInitials}
        />
      );
  } else {
    screen = (
      <HomeCard
        config={config}
        me={me}
        localSelfie={localSelfie}
        onChangePhoto={() => {
          setPhotoStep('consent');
          setEditingPhoto(true);
        }}
      />
    );
  }

  return (
    <div className={`phone-root ${config?.phoneTheme === 'light' ? 'light' : 'dark'}`}>
      <div className="glow" />
      <div className="phone">
        {!online && <ConnectionBanner />}
        {screen}
      </div>
    </div>
  );
}

// ============================== led/LedApp.js ==============================
// LED display in the Constellation style: starfield, wandering nodes (one per
// person, turning into their selfie once it arrives), gold links between people
// with similar profiles, flash links when someone joins, docked QR panel.

const LED_TOP_BAR = 64;
const LINK_MIN_SHARED = 2; // persistent gold link when 2+ profile answers match
const LINKS_PER_NODE = 3;
const LABEL_LIMIT = 160; // above this many people, only new arrivals get a name label
const NEW_LABEL_MS = 8000;

const qrPanelWidth = (w) => Math.round(Math.min(480, Math.max(300, w * 0.24)));

function sharedCount(a = [], b = []) {
  let s = 0;
  for (let i = 0; i < a.length; i++) if (a[i] >= 0 && a[i] === b[i]) s++;
  return s;
}

function makeHalo(colour) {
  const size = 96;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, colour);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

function ledTruncate(ctx, text, maxWidth) {
  if (!text) return '';
  if (ctx.measureText(text).width <= maxWidth) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxWidth) t = t.slice(0, -1);
  return `${t}…`;
}

function LedApp() {
  const canvasRef = useRef(null);
  const nodesRef = useRef([]);
  const byIdRef = useRef(new Map());
  const linksRef = useRef([]);
  const flashRef = useRef([]);
  const starsRef = useRef([]);
  const qrOpenRef = useRef(true);
  const linkTimer = useRef(null);
  const dims = useRef({ w: window.innerWidth, h: window.innerHeight });

  const [config, setConfig] = useState(null);
  const [stats, setStats] = useState({ joined: 0, selfies: 0 });
  const [online, setOnline] = useState(false);
  const [qrOpen, setQrOpen] = useState(true);
  const [fullscreen, setFullscreen] = useState(!!document.fullscreenElement);
  const [width, setWidth] = useState(window.innerWidth);

  useEffect(() => {
    qrOpenRef.current = qrOpen;
  }, [qrOpen]);

  // ---------- node model ----------
  const rightWall = () => dims.current.w - (qrOpenRef.current ? qrPanelWidth(dims.current.w) : 0);

  const loadImage = (n) => {
    if (!n.hasSelfie) {
      n.img = null;
      return;
    }
    const img = new Image();
    img.onload = () => {
      n.img = img;
    };
    img.src = `${selfieUrl(n.id)}?v=${Date.now()}`;
  };

  const recomputeLinks = () => {
    const nodes = nodesRef.current;
    const best = new Map();
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const s = sharedCount(nodes[i].vector, nodes[j].vector);
        if (s < LINK_MIN_SHARED) continue;
        const r = Math.random();
        (best.get(i) || best.set(i, []).get(i)).push({ j, s, r });
        (best.get(j) || best.set(j, []).get(j)).push({ j: i, s, r });
      }
    }
    const seen = new Set();
    const links = [];
    best.forEach((list, i) => {
      list.sort((x, y) => y.s - x.s || x.r - y.r);
      list.slice(0, LINKS_PER_NODE).forEach(({ j, s }) => {
        const key = i < j ? `${i}:${j}` : `${j}:${i}`;
        if (seen.has(key)) return;
        seen.add(key);
        links.push({ a: nodes[i], b: nodes[j], s });
      });
    });
    linksRef.current = links;
  };

  const scheduleLinks = () => {
    if (linkTimer.current) return;
    linkTimer.current = setTimeout(() => {
      linkTimer.current = null;
      recomputeLinks();
    }, 400);
  };

  const upsertNode = (d, fresh) => {
    const byId = byIdRef.current;
    let n = byId.get(d.id);
    if (n) {
      const gotSelfie = !n.hasSelfie && d.hasSelfie;
      const lostSelfie = n.hasSelfie && !d.hasSelfie;
      n.name = d.name;
      n.vector = d.vector;
      n.hasSelfie = d.hasSelfie;
      if (gotSelfie) {
        n.pulseUntil = performance.now() + 1400;
        loadImage(n);
      }
      if (lostSelfie) n.img = null;
      return n;
    }
    const { h } = dims.current;
    const wall = rightWall();
    const angle = Math.random() * Math.PI * 2;
    const speed = 40 + Math.random() * 30;
    n = {
      id: d.id,
      name: d.name,
      vector: d.vector,
      hasSelfie: d.hasSelfie,
      img: null,
      x: fresh ? wall / 2 + (Math.random() - 0.5) * 160 : 30 + Math.random() * (wall - 60),
      y: fresh
        ? LED_TOP_BAR + (h - LED_TOP_BAR) / 2 + (Math.random() - 0.5) * 120
        : LED_TOP_BAR + 30 + Math.random() * (h - LED_TOP_BAR - 60),
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      bornAt: fresh ? performance.now() : -1e9,
      pulseUntil: 0,
    };
    nodesRef.current.push(n);
    byId.set(n.id, n);
    loadImage(n);
    return n;
  };

  const flashFrom = (n) => {
    const peers = nodesRef.current
      .filter((m) => m !== n)
      .map((m) => ({ m, s: sharedCount(n.vector, m.vector), r: Math.random() }))
      .filter((x) => x.s >= 2)
      .sort((x, y) => y.s - x.s || x.r - y.r)
      .slice(0, 3);
    const now = performance.now();
    peers.forEach(({ m }) => flashRef.current.push({ a: n, b: m, bornAt: now }));
  };

  const removeNode = (id) => {
    const n = byIdRef.current.get(id);
    if (!n) return;
    byIdRef.current.delete(id);
    nodesRef.current = nodesRef.current.filter((x) => x !== n);
    flashRef.current = flashRef.current.filter((f) => f.a !== n && f.b !== n);
    scheduleLinks();
  };

  const replaceAll = (list) => {
    const keep = new Set(list.map((d) => d.id));
    [...byIdRef.current.keys()].forEach((id) => !keep.has(id) && removeNode(id));
    list.forEach((d) => upsertNode(d, false));
    recomputeLinks();
  };

  const clearAll = () => {
    nodesRef.current = [];
    byIdRef.current = new Map();
    linksRef.current = [];
    flashRef.current = [];
  };

  // ---------- draw loop ----------
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const haloDot = makeHalo('rgba(232,87,26,0.33)');
    const haloFace = makeHalo('rgba(232,185,35,0.28)');
    let bg = null;
    let raf;
    let last = null;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      dims.current = { w: window.innerWidth, h: window.innerHeight };
      const { w, h } = dims.current;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      bg = ctx.createRadialGradient(w / 2, h * 0.35, 0, w / 2, h * 0.35, Math.max(w, h) * 0.85);
      bg.addColorStop(0, '#1a1410');
      bg.addColorStop(0.6, '#111016');
      bg.addColorStop(1, '#07080b');
      starsRef.current = Array.from({ length: Math.round((w * h) / 11000) }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        r: Math.random() * 1.3 + 0.3,
        tw: Math.random() * Math.PI * 2,
        sp: 0.4 + Math.random() * 1.2,
      }));
      setWidth(w);
    };
    resize();
    window.addEventListener('resize', resize);

    const CELL = 46;
    const MIN_DIST = 46;

    const draw = (ts) => {
      const { w, h } = dims.current;
      const now = performance.now();
      const dt = Math.min(last ? (ts - last) / 1000 : 0.016, 0.05);
      last = ts;
      const nodes = nodesRef.current;
      const wall = rightWall();
      const top = LED_TOP_BAR + 18;
      const big = nodes.length > 300;

      // --- motion: wander + jitter, grid-based repulsion, damping, bounce ---
      for (const n of nodes) {
        n.vx += (Math.random() - 0.5) * 30 * dt;
        n.vy += (Math.random() - 0.5) * 30 * dt;
      }
      const grid = new Map();
      nodes.forEach((n, i) => {
        n._i = i;
        const k = `${(n.x / CELL) | 0},${(n.y / CELL) | 0}`;
        (grid.get(k) || grid.set(k, []).get(k)).push(n);
      });
      for (const a of nodes) {
        const cx = (a.x / CELL) | 0;
        const cy = (a.y / CELL) | 0;
        for (let gx = cx - 1; gx <= cx + 1; gx++) {
          for (let gy = cy - 1; gy <= cy + 1; gy++) {
            const cell = grid.get(`${gx},${gy}`);
            if (!cell) continue;
            for (const b of cell) {
              if (b._i <= a._i) continue;
              const dx = b.x - a.x;
              const dy = b.y - a.y;
              const d2 = dx * dx + dy * dy;
              if (d2 < MIN_DIST * MIN_DIST && d2 > 0.01) {
                const d = Math.sqrt(d2);
                const push = (MIN_DIST - d) * 1.6 * dt;
                const nx = dx / d;
                const ny = dy / d;
                a.vx -= nx * push;
                a.vy -= ny * push;
                b.vx += nx * push;
                b.vy += ny * push;
              }
            }
          }
        }
      }
      for (const n of nodes) {
        n.vx *= Math.pow(0.4, dt);
        n.vy *= Math.pow(0.4, dt);
        const sp = Math.hypot(n.vx, n.vy);
        if (sp > 0.01 && sp < 28) {
          n.vx *= 28 / sp;
          n.vy *= 28 / sp;
        } else if (sp > 85) {
          n.vx = (n.vx / sp) * 85;
          n.vy = (n.vy / sp) * 85;
        }
        n.x += n.vx * dt;
        n.y += n.vy * dt;
        const r = 16;
        if (n.x < r) {
          n.x = r;
          n.vx = Math.abs(n.vx);
        }
        if (n.x > wall - r) {
          n.x = wall - r;
          n.vx = -Math.abs(n.vx);
        }
        if (n.y < top + r) {
          n.y = top + r;
          n.vy = Math.abs(n.vy);
        }
        if (n.y > h - r) {
          n.y = h - r;
          n.vy = -Math.abs(n.vy);
        }
      }

      // --- background + stars ---
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
      for (const s of starsRef.current) {
        const tw = 0.35 + 0.65 * Math.abs(Math.sin((ts / 1000) * s.sp + s.tw));
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(245,240,232,${0.12 * tw})`;
        ctx.fill();
      }

      // --- persistent links (similar profiles) ---
      ctx.lineWidth = 0.8;
      for (const { a, b, s } of linksRef.current) {
        const alpha = Math.min(0.42, 0.14 + (s - LINK_MIN_SHARED) * 0.1);
        ctx.strokeStyle = `rgba(232,185,35,${alpha})`;
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo(mx - dy * 0.08, my + dx * 0.08, b.x, b.y);
        ctx.stroke();
      }

      // --- flash links (new arrival connecting) ---
      flashRef.current = flashRef.current.filter((f) => now - f.bornAt < 1600);
      for (const { a, b, bornAt } of flashRef.current) {
        const fade = 1 - (now - bornAt) / 1600;
        ctx.strokeStyle = `rgba(255,180,80,${fade * 0.85})`;
        ctx.lineWidth = 1.6 + fade * 1.6;
        ctx.shadowColor = 'rgba(255,150,60,0.8)';
        ctx.shadowBlur = 8 * fade;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.shadowBlur = 0;
      }

      // --- nodes ---
      const showAllLabels = nodes.length <= LABEL_LIMIT;
      ctx.font = "500 11.5px Inter, system-ui, sans-serif";
      ctx.textAlign = 'left';
      for (const n of nodes) {
        const age = now - n.bornAt;
        const entry = Math.min(1, age / 600);
        const pulsing = now < n.pulseUntil;
        const pulseAmt = pulsing ? 1 + 0.6 * ((n.pulseUntil - now) / 1400) : 1;
        const face = !!n.img;
        const base = face ? (big ? 10 : 13) : big ? 5 : 6.5;
        const r = base * pulseAmt * entry;
        if (r <= 0.2) continue;

        // arrival ripple
        if (age < 1600) {
          const t = age / 1600;
          ctx.beginPath();
          ctx.arc(n.x, n.y, base + t * 44, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(232,185,35,${0.75 * (1 - t)})`;
          ctx.lineWidth = 2;
          ctx.stroke();
        }

        const halo = r * 4.5;
        ctx.drawImage(face ? haloFace : haloDot, n.x - halo, n.y - halo, halo * 2, halo * 2);

        if (face) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
          ctx.clip();
          ctx.drawImage(n.img, n.x - r, n.y - r, r * 2, r * 2);
          ctx.restore();
          ctx.beginPath();
          ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
          ctx.strokeStyle = pulsing ? 'rgba(255,200,90,1)' : 'rgba(232,185,35,0.85)';
          ctx.lineWidth = pulsing ? 2.5 : 1.5;
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
          ctx.fillStyle = '#e8571a';
          ctx.fill();
          ctx.beginPath();
          ctx.arc(n.x - r * 0.28, n.y - r * 0.28, r * 0.35, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255,255,255,0.55)';
          ctx.fill();
        }

        if (showAllLabels || age < NEW_LABEL_MS) {
          const fresh = age < NEW_LABEL_MS ? 1 - Math.max(0, age - NEW_LABEL_MS + 1500) / 1500 : 0;
          const alpha = showAllLabels ? 0.55 * entry : 0.8 * fresh;
          if (alpha > 0.02) {
            ctx.fillStyle = `rgba(245,240,232,${alpha})`;
            const lx = n.x + r + 6;
            ctx.fillText(ledTruncate(ctx, n.name, Math.max(40, wall - lx - 8)), lx, n.y + 4);
          }
        }
      }

      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------- realtime ----------
  useEffect(() => {
    const socket = getSocket();
    const hello = () => {
      setOnline(true);
      socket.emit('display:hello', {}, (res) => {
        if (!res) return;
        setStats(res.stats);
        setConfig(res.config);
        clearAll();
        (res.nodes || []).forEach((d) => upsertNode(d, false));
        recomputeLinks();
      });
    };
    const onStats = (s) => setStats(s);
    const onJoined = (d) => {
      const n = upsertNode(d, true);
      flashFrom(n);
      scheduleLinks();
    };
    const onNode = (d) => {
      const exists = byIdRef.current.has(d.id);
      upsertNode(d, !exists);
      scheduleLinks();
    };
    const onNodes = (list) => replaceAll(list);
    const onRemoved = ({ id }) => removeNode(id);
    const onConfig = (c) => setConfig(c);
    const onEvent = (event) => setConfig((c) => (c ? { ...c, event } : c));
    const onReset = () => {
      clearAll();
      setStats((s) => ({ ...s, joined: 0, selfies: 0 }));
    };
    const onDisconnect = () => setOnline(false);
    socket.on('connect', hello);
    socket.on('disconnect', onDisconnect);
    socket.on('stats', onStats);
    socket.on('joined', onJoined);
    socket.on('node', onNode);
    socket.on('nodes', onNodes);
    socket.on('node:removed', onRemoved);
    socket.on('config', onConfig);
    socket.on('event', onEvent);
    socket.on('reset', onReset);
    if (socket.connected) hello();
    return () => {
      socket.off('connect', hello);
      socket.off('disconnect', onDisconnect);
      socket.off('stats', onStats);
      socket.off('joined', onJoined);
      socket.off('node', onNode);
      socket.off('nodes', onNodes);
      socket.off('node:removed', onRemoved);
      socket.off('config', onConfig);
      socket.off('event', onEvent);
      socket.off('reset', onReset);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------- full screen + keys ----------
  useEffect(() => {
    const sync = () => setFullscreen(!!document.fullscreenElement);
    const onKey = (e) => {
      if (e.key === 'f' || e.key === 'F') toggleFullscreen();
      if (e.key === 'q' || e.key === 'Q') setQrOpen((o) => !o);
    };
    document.addEventListener('fullscreenchange', sync);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('fullscreenchange', sync);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  function toggleFullscreen() {
    try {
      const p = document.fullscreenElement
        ? document.exitFullscreen()
        : document.documentElement.requestFullscreen();
      if (p && p.catch) p.catch(() => {});
    } catch {
      /* not supported */
    }
  }

  const joinUrl = config?.joinUrl || `${window.location.origin}/`;
  const displayUrl = joinUrl.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const joinOpen = !!config?.event?.joinOpen;
  const qrW = qrPanelWidth(width);
  const taps = config?.profileQuestions?.length || 5;
  const compact = width < 1500;

  return (
    <div className="led-root">
      <canvas ref={canvasRef} className="led-canvas" />

      <header className="led-bar">
        <div className="led-bar-left">
          <img src="/logo.png" alt="Carnelian" className="led-bar-logo" />
          <div className="led-bar-titles">
            <span className="led-bar-title">{config?.eventName || 'MADE OF US'}</span>
            {config?.eventSubtitle && <span className="led-bar-sub">{config.eventSubtitle}</span>}
          </div>
        </div>
        <div className="led-bar-center">
          <span className="led-num">{stats.joined}</span>
          <span className="led-num-label">joined</span>
          <span className="led-sep" />
          <span className="led-num gold">{stats.selfies}</span>
          <span className="led-num-label">faces</span>
        </div>
        <div className="led-bar-right">
          {!compact && <span className="led-tag">Convey Meaning. Create Significance.</span>}
          <button className={`led-pill ${qrOpen ? 'on' : ''}`} onClick={() => setQrOpen((o) => !o)}>
            <QrCode size={15} aria-hidden /> {qrOpen ? 'Hide QR' : 'QR code'}
          </button>
          <button className={`led-pill ${fullscreen ? 'on' : ''}`} onClick={toggleFullscreen} title="Full screen (F)">
            {fullscreen ? <Minimize size={15} aria-hidden /> : <Maximize size={15} aria-hidden />}
            {!compact && (fullscreen ? 'Exit full screen' : 'Full screen')}
          </button>
        </div>
      </header>

      {qrOpen && (
        <aside className="led-qr-panel" style={{ width: qrW }}>
          <div className="led-qr-label">{joinOpen ? 'Scan to join' : 'Joining opens shortly'}</div>
          <div className={`led-qr-card ${joinOpen ? '' : 'dim'}`}>
            <QRCodeSVG value={joinUrl} size={qrW - 84} bgColor="#fdfaf5" fgColor="#14100c" level="M" />
          </div>
          <div className="led-qr-url">{displayUrl}</div>
          <div className="led-steps-list">
            <div className="led-step">
              <span className="led-step-icon">
                <Smartphone size={16} aria-hidden />
              </span>
              Scan with your phone camera
            </div>
            <div className="led-step">
              <span className="led-step-icon">
                <Check size={16} aria-hidden />
              </span>
              Answer {taps} quick taps
            </div>
            <div className="led-step">
              <span className="led-step-icon">
                <Camera size={16} aria-hidden />
              </span>
              Take a selfie
            </div>
          </div>
          <div className="led-bigcount">
            <span className="led-bigcount-num">{stats.joined}</span>
            <span className="led-bigcount-label">people are part of the picture</span>
          </div>
        </aside>
      )}

      {stats.joined === 0 && (
        <div className="led-empty" style={{ right: qrOpen ? qrW : 0 }}>
          <div className="led-empty-kicker">{config?.eventSubtitle}</div>
          <div className="led-empty-title">{joinOpen ? 'Scan the code to join' : 'Joining opens shortly'}</div>
          <div className="led-empty-sub">Every person who joins appears here.</div>
        </div>
      )}

      {!online && <div className="led-offline">Reconnecting</div>}
    </div>
  );
}

// ============================== console/ConsoleApp.js ==============================
const PW_KEY = 'mou_admin';

// ---------- login ----------
function Login({ onLogin }) {
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      await api('/api/admin/login', { method: 'POST', admin: pw, retries: 0 });
      session.set(PW_KEY, pw);
      onLogin(pw);
    } catch (error) {
      setErr(error instanceof ApiError && error.status === 401 ? 'Wrong password' : 'Server not reachable');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="console-login">
      <form onSubmit={submit} className="card login-card">
        <img src="/logo.png" alt="Carnelian" className="c-logo-lg" />
        <div className="console-brand">MADE OF US</div>
        <h2>Facilitator console</h2>
        <input
          type="password"
          className="c-input"
          placeholder="Password"
          value={pw}
          onChange={(e) => setPw(e.target.value)}
          autoFocus
        />
        {err && <div className="c-error">{err}</div>}
        <button className="c-btn primary" disabled={!pw || busy}>
          {busy ? <Loader2 className="spin" size={16} /> : null} Sign in
        </button>
      </form>
    </div>
  );
}

// ---------- live ----------
function Stat({ label, value, icon: Icon }) {
  return (
    <div className="card stat">
      <div className="stat-label">
        <Icon size={16} aria-hidden /> {label}
      </div>
      <div className="stat-value">{value}</div>
    </div>
  );
}

function LiveTab({ stats, settings, admin, onEvent }) {
  const [busy, setBusy] = useState(false);
  const joinOpen = stats?.event?.joinOpen;
  const origin = window.location.origin;

  async function toggleJoin() {
    setBusy(true);
    try {
      await api('/api/admin/event', { method: 'POST', admin, body: { joinOpen: !joinOpen } });
      onEvent();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="tab">
      <div className="card join-control">
        <div>
          <div className="jc-title">Join is {joinOpen ? 'open' : 'closed'}</div>
          <div className="jc-sub">
            {joinOpen ? 'Phones can join now.' : 'Phones show "Joining opens soon" until you open it.'}
          </div>
        </div>
        <button className={`c-btn big ${joinOpen ? 'danger' : 'primary'}`} onClick={toggleJoin} disabled={busy}>
          {joinOpen ? <DoorClosed size={18} /> : <DoorOpen size={18} />} {joinOpen ? 'Close join' : 'Open join'}
        </button>
      </div>

      <div className="stats-row">
        <Stat label="Joined" value={stats?.joined ?? 0} icon={Users} />
        <Stat label="Selfies" value={stats?.selfies ?? 0} icon={ImageIcon} />
        <Stat label="Initials" value={stats?.initials ?? 0} icon={UserRound} />
        <Stat label="Photo pending" value={stats?.pendingPhoto ?? 0} icon={Activity} />
      </div>

      <div className="links-row">
        <a className="c-btn" href={`${origin}/?view=led`} target="_blank" rel="noreferrer">
          <Monitor size={16} /> Open LED view <ExternalLink size={14} />
        </a>
        <a className="c-btn" href={`${origin}/`} target="_blank" rel="noreferrer">
          <Smartphone size={16} /> Open phone view <ExternalLink size={14} />
        </a>
      </div>

      <h3 className="section-title">Who is in the room</h3>
      <div className="breakdown-grid">
        {(settings?.profileQuestions || []).map((q) => {
          const counts = stats?.breakdown?.[q.key] || {};
          const max = Math.max(1, ...Object.values(counts));
          return (
            <div className="card breakdown" key={q.key}>
              <div className="bd-title">
                {q.label} <span className="bd-weight">weight {q.weight}</span>
              </div>
              {q.options.map((o) => (
                <div className="bd-row" key={o}>
                  <span className="bd-label">{o}</span>
                  <span className="bd-bar">
                    <span style={{ width: `${((counts[o] || 0) / max) * 100}%` }} />
                  </span>
                  <span className="bd-num">{counts[o] || 0}</span>
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------- participants ----------
function ParticipantsTab({ admin, settings, version }) {
  const [list, setList] = useState([]);
  const [q, setQ] = useState('');
  const [confirmId, setConfirmId] = useState(null);
  const last = useRef(0);
  const timer = useRef(null);

  const load = useCallback(async () => {
    last.current = Date.now();
    const res = await api('/api/admin/participants', { admin }).catch(() => null);
    if (res) setList(res.participants);
  }, [admin]);

  // Refresh on stats changes, at most every 3 seconds
  useEffect(() => {
    const wait = Math.max(0, 3000 - (Date.now() - last.current));
    clearTimeout(timer.current);
    timer.current = setTimeout(load, wait);
    return () => clearTimeout(timer.current);
  }, [version, load]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return list;
    return list.filter(
      (p) =>
        p.name.toLowerCase().includes(s) ||
        p.shortCode.includes(s) ||
        Object.values(p.profile || {}).some((v) => String(v).toLowerCase().includes(s))
    );
  }, [list, q]);

  async function setHidden(p, hidden) {
    await api(`/api/admin/participants/${p.id}/hidden`, { method: 'POST', admin, body: { hidden } });
    setList((l) => l.map((x) => (x.id === p.id ? { ...x, hidden } : x)));
  }

  async function remove(p) {
    if (confirmId !== p.id) {
      setConfirmId(p.id);
      setTimeout(() => setConfirmId((c) => (c === p.id ? null : c)), 4000);
      return;
    }
    await api(`/api/admin/participants/${p.id}`, { method: 'DELETE', admin });
    setList((l) => l.filter((x) => x.id !== p.id));
    setConfirmId(null);
  }

  const cols = settings?.profileQuestions || [];

  return (
    <div className="tab">
      <div className="search-row">
        <Search size={18} aria-hidden />
        <input
          className="c-input"
          placeholder="Search name, code or profile"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <span className="muted">
          {filtered.length} of {list.length}
        </span>
      </div>
      <div className="card table-wrap">
        <table className="c-table">
          <thead>
            <tr>
              <th>Tile</th>
              <th>Name</th>
              <th>Code</th>
              {cols.map((c) => (
                <th key={c.key}>{c.key}</th>
              ))}
              <th>Photo</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {filtered.map((p) => (
              <tr key={p.id} className={p.hidden ? 'row-hidden' : ''}>
                <td>
                  <div className="c-thumb">
                    {p.hasSelfie && !p.hidden ? (
                      <img src={selfieUrl(p.id)} alt="" loading="lazy" />
                    ) : (
                      <span>{initialsOf(p.name)}</span>
                    )}
                  </div>
                </td>
                <td className="strong">{p.name}</td>
                <td className="mono">{p.shortCode}</td>
                {cols.map((c) => (
                  <td key={c.key}>{p.profile?.[c.key]}</td>
                ))}
                <td>{p.photoChoice || 'pending'}</td>
                <td className="actions">
                  <button
                    className="c-icon"
                    title={p.hidden ? 'Show tile' : 'Hide tile'}
                    onClick={() => setHidden(p, !p.hidden)}
                  >
                    {p.hidden ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                  <button
                    className={`c-icon ${confirmId === p.id ? 'confirm' : ''}`}
                    title="Remove participant"
                    onClick={() => remove(p)}
                  >
                    <Trash2 size={16} /> {confirmId === p.id ? 'Confirm' : ''}
                  </button>
                </td>
              </tr>
            ))}
            {!filtered.length && (
              <tr>
                <td colSpan={cols.length + 5} className="muted empty">
                  No participants yet
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------- settings ----------
function SettingsTab({ admin, settings, onSaved }) {
  const [draft, setDraft] = useState(() => toDraft(settings));
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [resetText, setResetText] = useState('');
  const [purgeArmed, setPurgeArmed] = useState(false);

  useEffect(() => setDraft(toDraft(settings)), [settings]);

  function toDraft(s) {
    if (!s) return null;
    return {
      ...s,
      profileQuestions: s.profileQuestions.map((q) => ({ ...q, optionsText: q.options.join('\n') })),
    };
  }

  const setQ = (i, patch) =>
    setDraft((d) => ({ ...d, profileQuestions: d.profileQuestions.map((q, k) => (k === i ? { ...q, ...patch } : q)) }));

  async function save() {
    setBusy(true);
    setMsg('');
    try {
      const body = {
        eventName: draft.eventName,
        eventSubtitle: draft.eventSubtitle,
        joinUrl: draft.joinUrl,
        teamCount: Number(draft.teamCount),
        consentDeletionDays: Number(draft.consentDeletionDays),
        phoneTheme: draft.phoneTheme || 'dark',
        profileQuestions: draft.profileQuestions.map((q) => ({
          key: q.key,
          label: q.label,
          weight: Number(q.weight),
          options: q.optionsText.split('\n'),
        })),
      };
      await api('/api/admin/settings', { method: 'POST', admin, body });
      setMsg('Saved');
      onSaved();
    } catch (err) {
      setMsg(err.body?.error ? `Not saved: ${err.body.error}${err.body.key ? ` (${err.body.key})` : ''}` : 'Not saved');
    } finally {
      setBusy(false);
    }
  }

  async function purge() {
    if (!purgeArmed) {
      setPurgeArmed(true);
      setTimeout(() => setPurgeArmed(false), 4000);
      return;
    }
    await api('/api/admin/purge-selfies', { method: 'POST', admin });
    setPurgeArmed(false);
    setMsg('All selfies deleted');
    onSaved();
  }

  async function reset() {
    await api('/api/admin/reset', { method: 'POST', admin, body: { confirm: resetText } });
    setResetText('');
    setMsg('Event reset');
    onSaved();
  }

  if (!draft) return null;

  return (
    <div className="tab settings">
      <div className="card form-grid">
        <label>
          Event name
          <input className="c-input" value={draft.eventName} onChange={(e) => setDraft({ ...draft, eventName: e.target.value })} />
        </label>
        <label>
          Subtitle
          <input
            className="c-input"
            value={draft.eventSubtitle}
            onChange={(e) => setDraft({ ...draft, eventSubtitle: e.target.value })}
          />
        </label>
        <label>
          Join URL on LED (blank = this site)
          <input
            className="c-input"
            value={draft.joinUrl}
            placeholder={`${window.location.origin}/`}
            onChange={(e) => setDraft({ ...draft, joinUrl: e.target.value })}
          />
        </label>
        <label>
          Team count (2 to 20)
          <input
            className="c-input"
            type="number"
            min={2}
            max={20}
            value={draft.teamCount}
            onChange={(e) => setDraft({ ...draft, teamCount: e.target.value })}
          />
        </label>
        <label>
          Photo deletion period (days)
          <input
            className="c-input"
            type="number"
            min={1}
            max={90}
            value={draft.consentDeletionDays}
            onChange={(e) => setDraft({ ...draft, consentDeletionDays: e.target.value })}
          />
        </label>
        <label>
          Phone theme
          <select
            className="c-input"
            value={draft.phoneTheme || 'dark'}
            onChange={(e) => setDraft({ ...draft, phoneTheme: e.target.value })}
          >
            <option value="dark">Dark (Constellation)</option>
            <option value="light">Light (bright sunlight)</option>
          </select>
        </label>
      </div>

      <h3 className="section-title">Profile questions (drive team formation)</h3>
      <div className="q-list">
        {draft.profileQuestions.map((q, i) => (
          <div className="card q-card" key={i}>
            <div className="q-head">
              <label>
                Key
                <input className="c-input mono" value={q.key} onChange={(e) => setQ(i, { key: e.target.value })} />
              </label>
              <label className="grow">
                Question shown on phone
                <input className="c-input" value={q.label} onChange={(e) => setQ(i, { label: e.target.value })} />
              </label>
              <label>
                Weight
                <input
                  className="c-input"
                  type="number"
                  step="0.5"
                  min={0}
                  value={q.weight}
                  onChange={(e) => setQ(i, { weight: e.target.value })}
                />
              </label>
              <button
                className="c-icon"
                title="Remove question"
                onClick={() => setDraft((d) => ({ ...d, profileQuestions: d.profileQuestions.filter((_, k) => k !== i) }))}
              >
                <Trash2 size={16} />
              </button>
            </div>
            <label>
              Options (one per line)
              <textarea
                className="c-input"
                rows={Math.min(10, Math.max(3, q.optionsText.split('\n').length))}
                value={q.optionsText}
                onChange={(e) => setQ(i, { optionsText: e.target.value })}
              />
            </label>
          </div>
        ))}
      </div>
      <div className="links-row">
        <button
          className="c-btn"
          onClick={() =>
            setDraft((d) => ({
              ...d,
              profileQuestions: [...d.profileQuestions, { key: 'new', label: 'New question', weight: 1, optionsText: '' }],
            }))
          }
        >
          <Plus size={16} /> Add question
        </button>
        <button className="c-btn primary" onClick={save} disabled={busy}>
          {busy ? <Loader2 className="spin" size={16} /> : <Save size={16} />} Save settings
        </button>
        {msg && <span className="c-msg">{msg}</span>}
      </div>

      <h3 className="section-title">Data</h3>
      <div className="card danger-zone">
        <div className="dz-row">
          <div>
            <strong>Delete all selfies</strong>
            <div className="muted">Use after the event to meet the deletion promise. Participants are kept.</div>
          </div>
          <button className={`c-btn ${purgeArmed ? 'danger' : ''}`} onClick={purge}>
            <Trash2 size={16} /> {purgeArmed ? 'Click again to confirm' : 'Delete selfies'}
          </button>
        </div>
        <div className="dz-row">
          <div>
            <strong>Reset event</strong>
            <div className="muted">Removes every participant and selfie. Type RESET to enable.</div>
          </div>
          <div className="dz-reset">
            <input className="c-input mono" value={resetText} onChange={(e) => setResetText(e.target.value)} placeholder="RESET" />
            <button className="c-btn danger" disabled={resetText !== 'RESET'} onClick={reset}>
              Reset
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------- shell ----------
function ConsoleApp() {
  const [admin, setAdmin] = useState(() => session.get(PW_KEY));
  const [tab, setTab] = useState('live');
  const [state, setState] = useState(null);
  const [stats, setStats] = useState(null);
  const [version, setVersion] = useState(0);
  const [online, setOnline] = useState(false);

  const loadState = useCallback(async () => {
    try {
      const res = await api('/api/admin/state', { admin });
      setState(res);
      setStats(res.stats);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        session.remove(PW_KEY);
        setAdmin(null);
      }
    }
  }, [admin]);

  useEffect(() => {
    if (!admin) return undefined;
    loadState();
    const socket = getSocket();
    const hello = () => {
      setOnline(true);
      socket.emit('admin:hello', { password: admin }, (res) => res?.ok && setStats(res.stats));
    };
    const onStats = (s) => {
      setStats(s);
      setVersion((v) => v + 1);
    };
    const onDisconnect = () => setOnline(false);
    socket.on('connect', hello);
    socket.on('disconnect', onDisconnect);
    socket.on('stats', onStats);
    if (socket.connected) hello();
    return () => {
      socket.off('connect', hello);
      socket.off('disconnect', onDisconnect);
      socket.off('stats', onStats);
    };
  }, [admin, loadState]);

  if (!admin) return <Login onLogin={setAdmin} />;

  const tabs = [
    { id: 'live', label: 'Live', icon: Activity },
    { id: 'people', label: 'Participants', icon: Users },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  return (
    <div className="console">
      <header className="c-header">
        <div className="c-brand-row">
          <img src="/logo.png" alt="Carnelian" className="c-logo" />
          <div className="console-brand">MADE OF US</div>
        </div>
        <nav className="c-tabs">
          {tabs.map((t) => (
            <button key={t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>
              <t.icon size={16} aria-hidden /> {t.label}
            </button>
          ))}
        </nav>
        <div className="c-header-right">
          <span className={`c-dot ${online ? 'ok' : ''}`} /> {online ? 'Live' : 'Offline'}
          <button
            className="c-icon"
            title="Sign out"
            onClick={() => {
              session.remove(PW_KEY);
              setAdmin(null);
            }}
          >
            <LogOut size={16} />
          </button>
        </div>
      </header>
      <main className="c-main">
        {!state ? (
          <Loader2 className="spin muted" size={28} />
        ) : tab === 'live' ? (
          <LiveTab stats={stats} settings={state.settings} admin={admin} onEvent={loadState} />
        ) : tab === 'people' ? (
          <ParticipantsTab admin={admin} settings={state.settings} version={version} />
        ) : (
          <SettingsTab admin={admin} settings={state.settings} onSaved={loadState} />
        )}
      </main>
    </div>
  );
}

// ============================== styles ==============================
const CSS = `@import url('https://fonts.googleapis.com/css2?family=Poppins:wght@500;600;700;800&family=Inter:wght@400;500;600;700&display=swap');

/* ==========================================================================
   MADE OF US, Constellation theme (Carnelian)
   Phone: dark by default, light variant for bright sunlight (console setting).
   LED and console: dark.
   ========================================================================== */

:root {
  --carnelian: #c1440e;
  --carnelian-bright: #e8571a;
  --gold: #e8b923;
  --gold-bright: #f0c94a;
  --charcoal: #0b0c10;
  --charcoal-2: #14151d;
  --charcoal-3: #1d1f2a;
  --cream: #f5f0e8;
  --ok: #3ddc84;
  --red-soft: #ff9a9a;
  --font: 'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  --display: 'Poppins', 'Inter', system-ui, sans-serif;
  --grad: linear-gradient(135deg, var(--carnelian-bright), var(--carnelian));
}

* {
  box-sizing: border-box;
}

html,
body {
  margin: 0;
  padding: 0;
  background: var(--charcoal);
  color: var(--cream);
  font-family: var(--font);
  -webkit-font-smoothing: antialiased;
  -webkit-tap-highlight-color: transparent;
}

button,
input,
select,
textarea {
  font-family: inherit;
}

.spin {
  animation: spin 0.9s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
@keyframes rise {
  from {
    opacity: 0;
    transform: translateY(10px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

.visually-hidden {
  position: absolute !important;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}

.glow {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 0;
  background: radial-gradient(circle at 15% 10%, rgba(193, 68, 14, 0.2), transparent 45%),
    radial-gradient(circle at 85% 85%, rgba(232, 185, 35, 0.1), transparent 40%);
}

/* ============================== PHONE ============================== */

.phone-root {
  --bg: radial-gradient(ellipse at top, #1a1410 0%, var(--charcoal) 55%);
  --surface: linear-gradient(160deg, rgba(29, 31, 42, 0.92), rgba(20, 21, 29, 0.92));
  --surface-flat: rgba(255, 255, 255, 0.04);
  --line: rgba(255, 255, 255, 0.12);
  --ink: var(--cream);
  --ink-2: rgba(245, 240, 232, 0.68);
  --brand-sub: rgba(245, 240, 232, 0.6);
  --err-bg: rgba(255, 107, 107, 0.12);
  --err-ink: var(--red-soft);
  --track: rgba(255, 255, 255, 0.14);
  --qr-bg: #ffffff;
  position: relative;
  min-height: 100dvh;
  background: var(--bg);
  color: var(--ink);
}
.phone-root.light {
  --bg: #fdfaf5;
  --surface: #ffffff;
  --surface-flat: #f6efe5;
  --line: #e4d9ca;
  --ink: #1a1410;
  --ink-2: #5b4f44;
  --brand-sub: #6b5d50;
  --err-bg: #fdecea;
  --err-ink: #b3261e;
  --track: #e8ddcf;
}
.phone-root.light .glow {
  opacity: 0.35;
}

.phone {
  position: relative;
  z-index: 1;
  min-height: 100dvh;
  max-width: 480px;
  margin: 0 auto;
  font-size: 18px;
  line-height: 1.45;
  font-weight: 500;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
}

.phone .muted {
  color: var(--ink-2);
}

.screen {
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: max(20px, env(safe-area-inset-top)) 20px max(24px, env(safe-area-inset-bottom));
  animation: rise 0.4s ease-out both;
}
.screen.center {
  align-items: center;
  justify-content: center;
  text-align: center;
}
.screen h1 {
  font-family: var(--display);
  font-size: 28px;
  line-height: 1.22;
  font-weight: 800;
  margin: 8px 0 0;
  letter-spacing: -0.02em;
}
.lead {
  margin: 0;
  color: var(--ink-2);
  font-size: 18px;
}
.spacer {
  flex: 1;
  min-height: 8px;
}

.brand {
  display: grid;
  grid-template-columns: auto 1fr;
  grid-template-rows: auto auto;
  column-gap: 12px;
  align-items: center;
}
.brand-logo {
  grid-row: 1 / span 2;
  height: 44px;
  width: 44px;
  object-fit: contain;
  filter: drop-shadow(0 0 16px rgba(193, 68, 14, 0.35));
}
.brand-name {
  font-family: var(--display);
  font-weight: 800;
  font-size: 19px;
  letter-spacing: 0.12em;
  color: var(--carnelian-bright);
}
.brand-sub {
  font-size: 14px;
  font-weight: 600;
  color: var(--brand-sub);
}
.screen.center .brand {
  grid-template-columns: 1fr;
  justify-items: center;
  row-gap: 4px;
  margin-bottom: 12px;
}
.screen.center .brand-logo {
  grid-row: auto;
  height: 72px;
  width: 72px;
  margin-bottom: 8px;
}

.topbar {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 48px;
}
.topbar .progress {
  flex: 1;
}

.progress {
  display: flex;
  gap: 6px;
}
.progress span {
  flex: 1;
  height: 6px;
  border-radius: 6px;
  background: var(--track);
  transition: background 0.3s;
}
.progress span.on {
  background: var(--carnelian-bright);
}

.icon-btn {
  width: 48px;
  height: 48px;
  border-radius: 14px;
  border: 1.5px solid var(--line);
  background: var(--surface-flat);
  color: var(--ink);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
}

.btn {
  width: 100%;
  min-height: 60px;
  border-radius: 16px;
  border: 1.5px solid transparent;
  font-size: 18px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 0 18px;
  cursor: pointer;
  transition: transform 0.12s ease, box-shadow 0.15s, opacity 0.2s;
}
.btn:active {
  transform: scale(0.97);
}
.btn:disabled {
  opacity: 0.35;
}
.btn.primary {
  background: var(--grad);
  color: #fff;
  box-shadow: 0 6px 20px rgba(193, 68, 14, 0.35);
}
.btn.secondary {
  background: var(--surface-flat);
  color: var(--ink);
  border-color: var(--line);
}
.btn.ghost {
  background: transparent;
  color: var(--ink-2);
  min-height: 52px;
}

.text-input {
  width: 100%;
  min-height: 60px;
  border-radius: 14px;
  border: 1.5px solid var(--line);
  padding: 0 18px;
  font-size: 19px;
  font-weight: 600;
  color: var(--ink);
  background: var(--surface-flat);
  user-select: text;
  -webkit-user-select: text;
  transition: border-color 0.2s, box-shadow 0.2s;
}
.text-input::placeholder {
  color: var(--ink-2);
  opacity: 0.7;
}
.text-input:focus {
  outline: none;
  border-color: var(--carnelian-bright);
  box-shadow: 0 0 0 4px rgba(193, 68, 14, 0.18);
}

.options {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.options.grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
}
.option {
  min-height: 58px;
  border-radius: 16px;
  border: 1.5px solid var(--line);
  background: var(--surface-flat);
  color: var(--ink);
  font-size: 18px;
  font-weight: 600;
  text-align: left;
  padding: 12px 16px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  cursor: pointer;
  transition: all 0.18s;
}
.options.grid .option {
  font-size: 16px;
  padding: 10px 12px;
  min-height: 64px;
}
.option.selected {
  background: var(--grad);
  border-color: var(--carnelian-bright);
  color: #fff;
  box-shadow: 0 8px 26px rgba(193, 68, 14, 0.45);
}
.option:active {
  border-color: var(--carnelian-bright);
}

.busy-line {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--ink-2);
}

.error-line {
  background: var(--err-bg);
  color: var(--err-ink);
  border-radius: 12px;
  padding: 12px 14px;
  font-weight: 700;
  font-size: 16px;
}

.icon-bubble {
  width: 84px;
  height: 84px;
  border-radius: 50%;
  background: rgba(193, 68, 14, 0.15);
  border: 1px solid rgba(193, 68, 14, 0.35);
  color: var(--carnelian-bright);
  display: flex;
  align-items: center;
  justify-content: center;
}

.consent-box {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  background: var(--surface-flat);
  border: 1px solid var(--line);
  border-radius: 14px;
  padding: 14px 16px;
  font-size: 16px;
  color: var(--ink-2);
}
.consent-box svg {
  color: var(--gold);
  flex: none;
  margin-top: 2px;
}

.selfie-frame {
  align-self: center;
  width: min(72vw, 300px);
  aspect-ratio: 1;
  border-radius: 24px;
  border: 2px dashed var(--line);
  background: var(--surface-flat);
  color: var(--ink-2);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  padding: 0;
  cursor: pointer;
}
.selfie-frame img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.conn-banner {
  position: sticky;
  top: 0;
  z-index: 10;
  background: var(--carnelian);
  color: #fff;
  font-size: 15px;
  font-weight: 700;
  padding: 10px 16px;
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: center;
}

/* ---------- home card ---------- */
.screen.home {
  gap: 14px;
}
.home-top {
  min-height: 132px;
  display: flex;
}

.beacon {
  display: flex;
  align-items: center;
  gap: 16px;
  width: 100%;
  border-radius: 20px;
  padding: 14px;
  background: var(--surface);
  border: 2px solid var(--team);
  box-shadow: 0 0 34px color-mix(in srgb, var(--team) 35%, transparent);
}
.beacon-tile {
  width: 42vw;
  max-width: 200px;
  aspect-ratio: 1;
  border-radius: 18px;
  background: var(--team);
  display: flex;
  align-items: center;
  justify-content: center;
  flex: none;
}
.beacon-icon {
  width: 62%;
  height: 62%;
  color: #fff;
}
.beacon-team {
  font-family: var(--display);
  font-size: 34px;
  font-weight: 800;
  line-height: 1.05;
}
.beacon-desc {
  font-size: 18px;
  font-weight: 600;
  color: var(--ink-2);
  margin-top: 4px;
}

.beacon-placeholder {
  flex: 1;
  border: 2px dashed var(--line);
  border-radius: 20px;
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 18px;
  color: var(--ink-2);
}
.beacon-placeholder svg {
  color: var(--gold);
  flex: none;
}
.beacon-placeholder div {
  display: flex;
  flex-direction: column;
}
.beacon-placeholder strong {
  color: var(--ink);
  font-size: 19px;
}
.beacon-placeholder span {
  font-size: 16px;
}

.home-identity {
  display: flex;
  align-items: center;
  gap: 14px;
}
.mini-tile {
  width: 64px;
  height: 64px;
  border-radius: 14px;
  overflow: hidden;
  background: var(--grad);
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: var(--display);
  font-weight: 800;
  font-size: 22px;
  flex: none;
}
.mini-tile img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.home-name .name {
  font-family: var(--display);
  font-size: 24px;
  font-weight: 800;
  line-height: 1.15;
}
.link-btn {
  border: 0;
  background: none;
  padding: 4px 0;
  color: var(--carnelian-bright);
  font-size: 16px;
  font-weight: 700;
  text-decoration: underline;
  cursor: pointer;
}

.qr-card {
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 20px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}
.qr {
  width: min(62vw, 260px) !important;
  height: auto !important;
  background: var(--qr-bg);
  padding: 10px;
  border-radius: 14px;
}
.short-code {
  display: flex;
  gap: 8px;
}
.short-code span {
  width: 46px;
  height: 56px;
  border-radius: 10px;
  background: var(--surface-flat);
  border: 1.5px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: var(--display);
  font-size: 28px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}
.qr-hint {
  font-size: 15px;
  color: var(--ink-2);
}

.status-strip {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 14px;
  border-radius: 14px;
  background: rgba(193, 68, 14, 0.15);
  border: 1px solid rgba(193, 68, 14, 0.35);
  color: var(--carnelian-bright);
  font-weight: 700;
}
.phone-root.light .status-strip {
  color: var(--carnelian);
}

/* ============================== LED ============================== */

.led-root {
  position: fixed;
  inset: 0;
  overflow: hidden;
  background: #07080b;
  color: var(--cream);
  font-family: var(--font);
}
.led-canvas {
  position: absolute;
  top: 0;
  left: 0;
  z-index: 0;
}

.led-bar {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 64px;
  z-index: 15;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 28px;
  background: #0d0e12;
  border-bottom: 2px solid var(--carnelian-bright);
}
.led-bar-left,
.led-bar-right {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 12px;
}
.led-bar-right {
  justify-content: flex-end;
  gap: 14px;
}
.led-bar-logo {
  height: 40px;
}
.led-bar-titles {
  display: flex;
  flex-direction: column;
  line-height: 1.15;
}
.led-bar-title {
  font-family: var(--display);
  font-weight: 800;
  font-size: 17px;
  letter-spacing: 0.08em;
}
.led-bar-sub {
  font-size: 12px;
  color: rgba(245, 240, 232, 0.5);
}
.led-bar-center {
  flex: 1;
  display: flex;
  align-items: baseline;
  justify-content: center;
  gap: 6px;
  font-family: var(--display);
  font-weight: 700;
}
.led-num {
  color: var(--carnelian-bright);
  font-size: 19px;
  font-variant-numeric: tabular-nums;
}
.led-num.gold {
  color: var(--gold);
}
.led-num-label {
  color: rgba(245, 240, 232, 0.55);
  font-size: 15px;
}
.led-sep {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: rgba(245, 240, 232, 0.3);
  margin: 0 8px;
  align-self: center;
}
.led-tag {
  font-size: 11.5px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: rgba(245, 240, 232, 0.4);
  white-space: nowrap;
}
.led-pill {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 14px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.2);
  background: rgba(255, 255, 255, 0.04);
  color: var(--cream);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}
.led-pill.on {
  border-color: var(--carnelian-bright);
  background: rgba(232, 87, 26, 0.18);
}

.led-qr-panel {
  position: absolute;
  top: 66px;
  right: 0;
  bottom: 0;
  z-index: 10;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 18px;
  padding: 24px;
  background: rgba(13, 14, 18, 0.94);
  border-left: 1px solid rgba(232, 87, 26, 0.4);
  backdrop-filter: blur(10px);
  animation: rise 0.5s ease-out both;
}
.led-qr-label {
  font-size: 13px;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: rgba(232, 185, 35, 0.9);
  font-weight: 700;
}
.led-qr-card {
  padding: 16px;
  border-radius: 18px;
  background: #fdfaf5;
  box-shadow: 0 0 50px rgba(232, 185, 35, 0.25);
  transition: opacity 0.4s, box-shadow 0.4s;
}
.led-qr-card svg {
  display: block;
}
.led-qr-card.dim {
  opacity: 0.15;
  box-shadow: none;
}
.led-qr-url {
  font-family: var(--display);
  font-weight: 700;
  font-size: 16px;
  color: rgba(245, 240, 232, 0.8);
  text-align: center;
  word-break: break-all;
}
.led-steps-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: 100%;
  max-width: 340px;
}
.led-step {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 15px;
  color: rgba(245, 240, 232, 0.8);
}
.led-step-icon {
  width: 32px;
  height: 32px;
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(193, 68, 14, 0.15);
  border: 1px solid rgba(193, 68, 14, 0.35);
  color: var(--carnelian-bright);
  flex: none;
}
.led-bigcount {
  display: flex;
  flex-direction: column;
  align-items: center;
  margin-top: 6px;
}
.led-bigcount-num {
  font-family: var(--display);
  font-weight: 800;
  font-size: 64px;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  background: linear-gradient(135deg, var(--gold-bright), var(--carnelian-bright));
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}
.led-bigcount-label {
  font-size: 13px;
  color: rgba(245, 240, 232, 0.55);
  margin-top: 6px;
}

.led-empty {
  position: absolute;
  top: 64px;
  left: 0;
  bottom: 0;
  z-index: 5;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  pointer-events: none;
  animation: rise 0.6s ease-out both;
}
.led-empty-kicker {
  font-size: 14px;
  letter-spacing: 0.3em;
  text-transform: uppercase;
  color: rgba(232, 185, 35, 0.8);
  font-weight: 600;
  margin-bottom: 14px;
}
.led-empty-title {
  font-family: var(--display);
  font-weight: 800;
  font-size: clamp(36px, 5vw, 84px);
  letter-spacing: -0.02em;
  text-shadow: 0 0 60px rgba(232, 87, 26, 0.5);
}
.led-empty-sub {
  margin-top: 12px;
  font-size: 18px;
  color: rgba(245, 240, 232, 0.55);
}

.led-offline {
  position: absolute;
  top: 78px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 20;
  background: var(--carnelian);
  padding: 6px 16px;
  border-radius: 999px;
  font-weight: 700;
  font-size: 13px;
}

/* ============================== CONSOLE ============================== */

.console,
.console-login {
  min-height: 100vh;
  background: radial-gradient(ellipse at top, #1a1410 0%, var(--charcoal) 55%);
  color: var(--cream);
  font-size: 15px;
}
.console .muted,
.console-login .muted {
  color: rgba(245, 240, 232, 0.55);
}
.console-login {
  display: flex;
  align-items: center;
  justify-content: center;
}
.card {
  background: linear-gradient(160deg, rgba(29, 31, 42, 0.92), rgba(20, 21, 29, 0.92));
  border: 1px solid rgba(255, 255, 255, 0.07);
  border-radius: 16px;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.35);
}
.login-card {
  width: 360px;
  padding: 32px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
  text-align: center;
}
.login-card h2 {
  margin: 0 0 6px;
  font-family: var(--display);
  font-size: 20px;
}
.login-card .c-input,
.login-card .c-btn {
  width: 100%;
  justify-content: center;
}
.c-logo-lg {
  height: 64px;
  filter: drop-shadow(0 0 20px rgba(193, 68, 14, 0.35));
}
.console-brand {
  font-family: var(--display);
  font-weight: 800;
  letter-spacing: 0.12em;
  color: var(--carnelian-bright);
}
.c-brand-row {
  display: flex;
  align-items: center;
  gap: 10px;
}
.c-logo {
  height: 34px;
}

.c-header {
  position: sticky;
  top: 0;
  z-index: 5;
  display: flex;
  align-items: center;
  gap: 24px;
  padding: 12px 24px;
  background: rgba(11, 12, 16, 0.85);
  backdrop-filter: blur(12px);
  border-bottom: 1px solid rgba(255, 255, 255, 0.07);
}
.c-tabs {
  display: flex;
  gap: 6px;
  background: rgba(255, 255, 255, 0.04);
  padding: 5px;
  border-radius: 12px;
}
.c-tabs button {
  border: 0;
  background: transparent;
  padding: 8px 14px;
  border-radius: 9px;
  font-size: 14px;
  font-weight: 600;
  color: rgba(245, 240, 232, 0.6);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
}
.c-tabs button.active {
  background: var(--grad);
  color: #fff;
}
.c-header-right {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 8px;
  color: rgba(245, 240, 232, 0.6);
  font-weight: 600;
  font-size: 13px;
}
.c-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #ff6b6b;
}
.c-dot.ok {
  background: var(--ok);
  box-shadow: 0 0 10px rgba(61, 220, 132, 0.6);
}

.c-main {
  padding: 24px;
  max-width: 1280px;
  margin: 0 auto;
}
.tab {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.section-title {
  margin: 12px 0 0;
  font-size: 12px;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: rgba(245, 240, 232, 0.45);
}

.c-btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 10px 16px;
  border-radius: 12px;
  border: 1.5px solid rgba(255, 255, 255, 0.15);
  background: rgba(255, 255, 255, 0.03);
  color: var(--cream);
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  text-decoration: none;
  transition: border-color 0.15s, box-shadow 0.15s, transform 0.12s;
}
.c-btn:hover:not(:disabled) {
  border-color: rgba(255, 255, 255, 0.35);
}
.c-btn:active {
  transform: scale(0.97);
}
.c-btn:disabled {
  opacity: 0.3;
  cursor: default;
}
.c-btn.primary {
  background: var(--grad);
  border-color: transparent;
  color: #fff;
  box-shadow: 0 6px 20px rgba(193, 68, 14, 0.35);
}
.c-btn.danger {
  background: linear-gradient(135deg, #a83232, #7a1f1f);
  border-color: transparent;
  color: #fff;
  box-shadow: 0 6px 20px rgba(168, 50, 50, 0.3);
}
.c-btn.big {
  padding: 14px 22px;
  font-size: 16px;
}
.c-icon {
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(255, 255, 255, 0.04);
  border-radius: 8px;
  padding: 6px 8px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: rgba(245, 240, 232, 0.7);
  font-weight: 700;
  font-size: 13px;
}
.c-icon:hover {
  border-color: rgba(255, 255, 255, 0.3);
}
.c-icon.confirm {
  background: #a83232;
  border-color: #a83232;
  color: #fff;
}
.c-input {
  width: 100%;
  padding: 10px 12px;
  border: 1.5px solid rgba(255, 255, 255, 0.12);
  border-radius: 10px;
  font-size: 14px;
  color: var(--cream);
  background: rgba(255, 255, 255, 0.04);
}
.c-input::placeholder {
  color: rgba(245, 240, 232, 0.35);
}
.c-input:focus {
  outline: none;
  border-color: var(--carnelian-bright);
  box-shadow: 0 0 0 4px rgba(193, 68, 14, 0.15);
}
select.c-input option {
  background: var(--charcoal-3);
  color: var(--cream);
}
textarea.c-input {
  resize: vertical;
  line-height: 1.5;
}
.c-error {
  color: var(--red-soft);
  font-weight: 700;
}
.c-msg {
  font-weight: 700;
  color: var(--gold);
}
.mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}
.strong {
  font-weight: 700;
}

.join-control {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 20px 24px;
}
.jc-title {
  font-family: var(--display);
  font-size: 22px;
  font-weight: 700;
}
.jc-sub {
  color: rgba(245, 240, 232, 0.6);
}

.stats-row {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 12px;
}
.stat {
  padding: 18px 22px;
}
.stat-label {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: rgba(245, 240, 232, 0.45);
  font-weight: 600;
}
.stat-value {
  font-family: var(--display);
  font-size: 32px;
  font-weight: 700;
  margin-top: 4px;
  font-variant-numeric: tabular-nums;
}
.links-row {
  display: flex;
  gap: 10px;
  align-items: center;
  flex-wrap: wrap;
}

.breakdown-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(340px, 1fr));
  gap: 12px;
}
.breakdown {
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.bd-title {
  font-weight: 700;
  margin-bottom: 4px;
}
.bd-weight {
  font-weight: 600;
  color: var(--gold);
  font-size: 11px;
  margin-left: 6px;
  text-transform: uppercase;
  letter-spacing: 0.05em;
}
.bd-row {
  display: grid;
  grid-template-columns: 150px 1fr 40px;
  align-items: center;
  gap: 10px;
  font-size: 13px;
  color: rgba(245, 240, 232, 0.8);
}
.bd-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bd-bar {
  height: 8px;
  background: rgba(255, 255, 255, 0.07);
  border-radius: 999px;
  overflow: hidden;
}
.bd-bar span {
  display: block;
  height: 100%;
  background: linear-gradient(90deg, var(--carnelian), var(--gold));
  border-radius: 999px;
  transition: width 0.6s cubic-bezier(0.2, 0.8, 0.3, 1);
}
.bd-num {
  text-align: right;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.search-row {
  display: flex;
  align-items: center;
  gap: 10px;
  color: rgba(245, 240, 232, 0.55);
}
.search-row .c-input {
  max-width: 420px;
}
.table-wrap {
  overflow: auto;
}
.c-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}
.c-table th {
  text-align: left;
  padding: 12px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  color: rgba(245, 240, 232, 0.45);
  text-transform: uppercase;
  font-size: 11px;
  letter-spacing: 0.06em;
  position: sticky;
  top: 0;
  background: var(--charcoal-3);
}
.c-table td {
  padding: 8px 12px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.04);
  vertical-align: middle;
}
.c-table tbody tr:hover {
  background: rgba(255, 255, 255, 0.025);
}
.c-table .actions {
  display: flex;
  gap: 6px;
  justify-content: flex-end;
}
.c-table .empty {
  text-align: center;
  padding: 32px;
}
.row-hidden {
  opacity: 0.4;
}
.c-thumb {
  width: 36px;
  height: 36px;
  border-radius: 9px;
  background: var(--grad);
  color: #fff;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 800;
  font-size: 12px;
}
.c-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.settings label {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-weight: 600;
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: rgba(245, 240, 232, 0.5);
}
.settings label .c-input {
  text-transform: none;
  letter-spacing: normal;
  font-weight: 500;
}
.form-grid {
  padding: 18px;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 14px;
}
.q-list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(420px, 1fr));
  gap: 12px;
}
.q-card {
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.q-head {
  display: flex;
  gap: 10px;
  align-items: flex-end;
}
.q-head label {
  width: 100px;
}
.q-head label.grow {
  flex: 1;
  width: auto;
}
.danger-zone {
  padding: 4px 18px;
}
.dz-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 0;
}
.dz-row + .dz-row {
  border-top: 1px solid rgba(255, 255, 255, 0.07);
}
.dz-reset {
  display: flex;
  gap: 8px;
}
.dz-reset .c-input {
  width: 120px;
}

@media (max-width: 800px) {
  .stats-row {
    grid-template-columns: repeat(2, 1fr);
  }
  .c-header {
    flex-wrap: wrap;
    gap: 10px;
  }
}
`;

function GlobalStyles() {
  return <style>{CSS}</style>;
}

// ============================== app ==============================
export default function App() {
  const view = new URLSearchParams(window.location.search).get('view');
  let screen = <ParticipantApp />;
  if (view === 'led') screen = <LedApp />;
  if (view === 'console') screen = <ConsoleApp />;
  return (
    <>
      <GlobalStyles />
      {screen}
    </>
  );
}