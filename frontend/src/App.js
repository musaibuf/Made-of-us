// MADE OF US: single-file frontend (phone app, LED display, facilitator console)
//   /                 participant phone app
//   /?view=led        LED display
//   /?view=console    facilitator console
// Set REACT_APP_BACKEND_URL in .env (default http://localhost:4000)

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { QRCodeSVG } from 'qrcode.react';
import jsQR from 'jsqr';
import {
  CameraOff,
  CheckCircle2,
  ChevronRight,
  FileText,
  Fingerprint,
  Flag,
  Handshake,
  HeartHandshake,
  KeyRound,
  LifeBuoy,
  Lock,
  Megaphone,
  MessageSquareText,
  MessagesSquare,
  Navigation,
  Pause,
  PenLine,
  Play,
  Radar,
  RotateCcw,
  ScanLine,
  Send,
  Shuffle,
  Sparkles,
  Unlock,
  Wifi,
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
  } else if (me.teamId) {
    screen = <GameScreen config={config} me={me} token={token} onMe={setMe} />;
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

// ============================== participant/game.js ==============================
// Everything a phone shows after the join flow: team reveal, home card with tasks,
// Level 1 puzzles and key pass, Level 2 scenarios and hint trail, QR scanning,
// rescue, rescuer mode, final hold and the manifesto.

let SERVER_OFFSET = 0;
const serverNow = () => Date.now() + SERVER_OFFSET;
function syncServerClock(me) {
  if (me?.serverNow) SERVER_OFFSET = me.serverNow - Date.now();
}

function useTick(ms = 1000) {
  const [, setT] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setT((t) => t + 1), ms);
    return () => clearInterval(id);
  }, [ms]);
}

const secondsSince = (t) => (t ? Math.max(0, (serverNow() - t) / 1000) : 0);

// ---------- small building blocks ----------
function ProgressDots({ n }) {
  return (
    <div className="g-dots" aria-label={`${n} of 6 connections`}>
      {Array.from({ length: 6 }).map((_, i) => (
        <span key={i} className={i < n ? 'on' : ''} />
      ))}
    </div>
  );
}

function MiniBeacon({ person }) {
  if (!person) return null;
  const sym = BEACON_SYMBOLS[person.symbol];
  const Icon = sym?.Icon;
  return (
    <div className="g-target" style={{ '--team': person.hex || '#888' }}>
      <div className="g-target-tile">{Icon && <Icon strokeWidth={2.4} aria-hidden />}</div>
      <div>
        <div className="g-target-team">Team {person.teamNumber}</div>
        <div className="g-target-desc">
          {person.colour} {sym?.label}
        </div>
      </div>
    </div>
  );
}

function MyCode({ me, compact }) {
  return (
    <div className={`qr-card ${compact ? 'compact' : ''}`}>
      <QRCodeSVG value={`MOU-${me.shortCode}`} size={512} level="M" className="qr" marginSize={1} />
      <div className="short-code" aria-label={`Your code ${me.shortCode.split('').join(' ')}`}>
        {me.shortCode.split('').map((d, i) => (
          <span key={i}>{d}</span>
        ))}
      </div>
      <div className="qr-hint">Your code. People scan this to reach you.</div>
    </div>
  );
}

function TaskCard({ icon: Icon, tone = 'go', title, sub, onClick, children }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag className={`g-task ${tone}`} onClick={onClick}>
      <div className="g-task-row">
        {Icon && (
          <span className="g-task-icon">
            <Icon size={22} aria-hidden />
          </span>
        )}
        <span className="g-task-text">
          <strong>{title}</strong>
          {sub && <span>{sub}</span>}
        </span>
        {onClick && <ChevronRight size={22} className="g-task-chev" aria-hidden />}
      </div>
      {children}
    </Tag>
  );
}

function BackBar({ title, onBack }) {
  return (
    <div className="topbar">
      <button className="icon-btn" onClick={onBack} aria-label="Back">
        <ArrowLeft size={24} />
      </button>
      <div className="g-bar-title">{title}</div>
    </div>
  );
}

function TimerBar({ startedAt, hintAt, total = 120 }) {
  useTick(1000);
  const s = secondsSince(startedAt);
  const pct = Math.min(100, (s / total) * 100);
  return (
    <div className="g-timer">
      <span style={{ width: `${pct}%` }} />
      {hintAt && s < hintAt && <i style={{ left: `${(hintAt / total) * 100}%` }} />}
    </div>
  );
}

// ---------- Level 1 puzzles ----------
const SLIDE_DONE = '1,2,3,4,5,6,7,8,0';
function slideNeighbours(z) {
  const r = Math.floor(z / 3);
  const c = z % 3;
  const n = [];
  if (r > 0) n.push(z - 3);
  if (r < 2) n.push(z + 3);
  if (c > 0) n.push(z - 1);
  if (c < 2) n.push(z + 1);
  return n;
}
// Shortest path search: returns the index of the tile that should move next.
function nextSlideMove(tiles) {
  const start = tiles.join(',');
  if (start === SLIDE_DONE) return null;
  const prev = new Map([[start, null]]);
  const queue = [start];
  let head = 0;
  while (head < queue.length && prev.size < 200000) {
    const cur = queue[head++];
    if (cur === SLIDE_DONE) break;
    const s = cur.split(',').map(Number);
    const z = s.indexOf(0);
    for (const t of slideNeighbours(z)) {
      const n = s.slice();
      [n[z], n[t]] = [n[t], n[z]];
      const key = n.join(',');
      if (!prev.has(key)) {
        prev.set(key, { from: cur, moved: t });
        queue.push(key);
      }
    }
  }
  if (!prev.has(SLIDE_DONE)) return null;
  let k = SLIDE_DONE;
  let step = prev.get(k);
  while (step && step.from !== start) {
    k = step.from;
    step = prev.get(k);
  }
  return step ? step.moved : null;
}

function makeWordImage(word) {
  const size = 600;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, '#e8571a');
  grad.addColorStop(1, '#e8b923');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  g.strokeStyle = 'rgba(255,255,255,0.18)';
  g.lineWidth = 3;
  for (let i = -size; i < size * 2; i += 60) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i - size, size);
    g.stroke();
  }
  g.fillStyle = 'rgba(255,255,255,0.85)';
  g.font = '700 42px Poppins, Inter, sans-serif';
  g.textAlign = 'center';
  g.fillText('KEY', size / 2, size / 2 - 70);
  let fs = 150;
  g.font = `800 ${fs}px Poppins, Inter, sans-serif`;
  while (g.measureText(word).width > size - 60 && fs > 40) {
    fs -= 6;
    g.font = `800 ${fs}px Poppins, Inter, sans-serif`;
  }
  g.fillStyle = '#ffffff';
  g.shadowColor = 'rgba(0,0,0,0.25)';
  g.shadowBlur = 12;
  g.fillText(word, size / 2, size / 2 + fs / 3);
  return c.toDataURL('image/png');
}

function SlidePuzzle({ puzzle, hint, onSubmit, busy }) {
  const [tiles, setTiles] = useState(puzzle.tiles);
  const [flash, setFlash] = useState(null);
  const img = useMemo(() => makeWordImage(puzzle.word), [puzzle.word]);
  const solved = tiles.join(',') === SLIDE_DONE;

  useEffect(() => {
    if (!hint || solved) return;
    const t = setTimeout(() => setFlash(nextSlideMove(tiles)), 50);
    return () => clearTimeout(t);
  }, [hint, tiles, solved]);

  function tap(i) {
    if (busy || solved) return;
    const z = tiles.indexOf(0);
    if (!slideNeighbours(z).includes(i)) return;
    const n = tiles.slice();
    [n[z], n[i]] = [n[i], n[z]];
    setTiles(n);
    setFlash(null);
    if (n.join(',') === SLIDE_DONE) onSubmit(n);
  }

  return (
    <div className="pz">
      <p className="pz-help">Tap a tile next to the gap to slide it. Rebuild the picture to reveal the key.</p>
      <div className="slide-grid">
        {tiles.map((v, i) => {
          if (v === 0 && !solved) return <div key={i} className="slide-gap" />;
          const idx = v === 0 ? 8 : v - 1;
          return (
            <button
              key={i}
              className={`slide-tile ${flash === i ? 'flash' : ''}`}
              onClick={() => tap(i)}
              style={{
                backgroundImage: `url(${img})`,
                backgroundPosition: `${(idx % 3) * 50}% ${Math.floor(idx / 3) * 50}%`,
              }}
              aria-label={`Tile ${v}`}
            >
              {!solved && <span>{v}</span>}
            </button>
          );
        })}
      </div>
      {hint && !solved && <div className="pz-hint">Hint: slide the glowing tile next.</div>}
    </div>
  );
}

function SequencePuzzle({ puzzle, hint, onSubmit, busy, error }) {
  const [cards, setCards] = useState(puzzle.cards);
  const [sel, setSel] = useState(null);
  const locked = hint ? puzzle.hint.first : null;

  useEffect(() => {
    if (!hint) return;
    setCards((cs) => {
      const i = cs.indexOf(puzzle.hint.first);
      if (i <= 0) return cs;
      const n = cs.slice();
      [n[0], n[i]] = [n[i], n[0]];
      return n;
    });
  }, [hint, puzzle.hint.first]);

  function tap(i) {
    if (busy) return;
    if (locked && i === 0) return;
    if (sel === null) return setSel(i);
    if (sel === i) return setSel(null);
    const n = cards.slice();
    [n[sel], n[i]] = [n[i], n[sel]];
    setCards(n);
    setSel(null);
  }

  return (
    <div className="pz">
      <p className="pz-help">
        <strong>{puzzle.title}.</strong> Put the steps in order. Tap one card, then tap where it should go.
      </p>
      <div className="seq-list">
        {cards.map((c, i) => (
          <button
            key={c}
            className={`seq-card ${sel === i ? 'sel' : ''} ${locked && i === 0 ? 'locked' : ''}`}
            onClick={() => tap(i)}
          >
            <span className="seq-n">{i + 1}</span>
            <span>{c}</span>
            {locked && i === 0 && <Lock size={16} aria-hidden />}
          </button>
        ))}
      </div>
      {hint && <div className="pz-hint">Hint: the first step is locked in.</div>}
      {error && <div className="error-line">Not quite. Look again at the order.</div>}
      <button className="btn primary" onClick={() => onSubmit(cards)} disabled={busy}>
        {busy ? <Loader2 className="spin" size={20} aria-hidden /> : <Check size={20} aria-hidden />} Check my order
      </button>
    </div>
  );
}

const PAIR_COLOURS = ['#e8571a', '#00897b', '#7e57c2', '#039be5'];
function PairPuzzle({ puzzle, hint, onSubmit, busy, error }) {
  const [pairs, setPairs] = useState({});
  const [sel, setSel] = useState(null);
  const lockC = hint ? puzzle.hint.concept : null;

  useEffect(() => {
    if (!hint) return;
    setPairs((p) => {
      const n = {};
      for (const [c, m] of Object.entries(p)) if (c !== puzzle.hint.concept && m !== puzzle.hint.meaning) n[c] = m;
      n[puzzle.hint.concept] = puzzle.hint.meaning;
      return n;
    });
  }, [hint, puzzle.hint.concept, puzzle.hint.meaning]);

  const colourOf = (concept) => PAIR_COLOURS[puzzle.concepts.indexOf(concept) % PAIR_COLOURS.length];
  const conceptOfMeaning = (m) => Object.keys(pairs).find((c) => pairs[c] === m);

  function tapConcept(c) {
    if (busy || c === lockC) return;
    setSel(sel === c ? null : c);
  }
  function tapMeaning(m) {
    if (busy || !sel) return;
    if (lockC && pairs[lockC] === m) return;
    const n = { ...pairs };
    for (const c of Object.keys(n)) if (n[c] === m) delete n[c];
    n[sel] = m;
    setPairs(n);
    setSel(null);
  }
  const complete = Object.keys(pairs).length === puzzle.concepts.length;

  return (
    <div className="pz">
      <p className="pz-help">Match each idea to its meaning. Tap an idea, then tap its meaning.</p>
      <div className="pair-cols">
        <div className="pair-col">
          {puzzle.concepts.map((c) => (
            <button
              key={c}
              className={`pair-chip ${sel === c ? 'sel' : ''} ${pairs[c] ? 'done' : ''}`}
              style={pairs[c] ? { '--pc': colourOf(c) } : undefined}
              onClick={() => tapConcept(c)}
            >
              {c}
              {c === lockC && <Lock size={14} aria-hidden />}
            </button>
          ))}
        </div>
        <div className="pair-col">
          {puzzle.meanings.map((m) => {
            const c = conceptOfMeaning(m);
            return (
              <button
                key={m}
                className={`pair-chip meaning ${c ? 'done' : ''}`}
                style={c ? { '--pc': colourOf(c) } : undefined}
                onClick={() => tapMeaning(m)}
              >
                {m}
              </button>
            );
          })}
        </div>
      </div>
      {hint && <div className="pz-hint">Hint: one pair is locked in.</div>}
      {error && <div className="error-line">Not quite. Swap a pair and try again.</div>}
      <button className="btn primary" onClick={() => onSubmit(pairs)} disabled={busy || !complete}>
        {busy ? <Loader2 className="spin" size={20} aria-hidden /> : <Check size={20} aria-hidden />} Check my pairs
      </button>
    </div>
  );
}

function WeavePuzzle({ puzzle, hint, onSubmit, busy, error }) {
  const letters = useMemo(() => puzzle.letters.map((l, i) => ({ l, id: i })), [puzzle.letters]);
  const [slots, setSlots] = useState(() => Array(puzzle.length).fill(null));
  const lockedSlots = hint ? [0, puzzle.length - 1] : [];

  useEffect(() => {
    if (!hint) return;
    setSlots((s) => {
      const n = s.slice();
      const used = new Set();
      const place = (slot, ch) => {
        const cur = n[slot];
        if (cur !== null && letters[cur].l === ch) {
          used.add(cur);
          return;
        }
        const tile = letters.find((t) => t.l === ch && !used.has(t.id) && (n.indexOf(t.id) === -1 || n.indexOf(t.id) === slot));
        if (!tile) return;
        const where = n.indexOf(tile.id);
        if (where !== -1) n[where] = null;
        n[slot] = tile.id;
        used.add(tile.id);
      };
      place(0, puzzle.hint.first);
      place(puzzle.length - 1, puzzle.hint.last);
      return n;
    });
  }, [hint, letters, puzzle.hint.first, puzzle.hint.last, puzzle.length]);

  function tapLetter(t) {
    if (busy || slots.includes(t.id)) return;
    const i = slots.findIndex((s, k) => s === null && !lockedSlots.includes(k));
    if (i === -1) return;
    const n = slots.slice();
    n[i] = t.id;
    setSlots(n);
    if (n.every((x) => x !== null)) onSubmit(n.map((id) => letters[id].l).join(''));
  }
  function tapSlot(i) {
    if (busy || lockedSlots.includes(i) || slots[i] === null) return;
    const n = slots.slice();
    n[i] = null;
    setSlots(n);
  }

  return (
    <div className="pz">
      <div className="weave-clue">{puzzle.clue}</div>
      <div className="weave-slots">
        {slots.map((id, i) => (
          <button key={i} className={`weave-slot ${lockedSlots.includes(i) ? 'locked' : ''}`} onClick={() => tapSlot(i)}>
            {id !== null ? letters[id].l : ''}
          </button>
        ))}
      </div>
      <div className="weave-letters">
        {letters.map((t) => (
          <button key={t.id} className={`weave-letter ${slots.includes(t.id) ? 'used' : ''}`} onClick={() => tapLetter(t)}>
            {t.l}
          </button>
        ))}
      </div>
      {hint && <div className="pz-hint">Hint: the first and last letters are locked in.</div>}
      {error && <div className="error-line">Not quite. Tap a letter in the word to take it back out.</div>}
      <button className="btn secondary" onClick={() => setSlots(slots.map((s, i) => (lockedSlots.includes(i) ? s : null)))} disabled={busy}>
        <RotateCcw size={18} aria-hidden /> Clear
      </button>
    </div>
  );
}

function PuzzleBody({ puzzle, hint, onSubmit, busy, error }) {
  const props = { puzzle, hint, onSubmit, busy, error };
  const k = JSON.stringify(puzzle);
  if (puzzle.type === 'slide') return <SlidePuzzle key={k} {...props} />;
  if (puzzle.type === 'sequence') return <SequencePuzzle key={k} {...props} />;
  if (puzzle.type === 'pair') return <PairPuzzle key={k} {...props} />;
  return <WeavePuzzle key={k} {...props} />;
}

const PUZZLE_NAMES = { slide: 'Slide and Reveal', sequence: 'Sequence Builder', pair: 'Pair Match', weave: 'Letter Weave' };

function PuzzleScreen({ config, me, token, onMe, onBack, onStuck }) {
  useTick(1000);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const l1 = me.l1;
  const s = secondsSince(l1.startedAt);
  const hint = s >= (config.puzzleHintSeconds || 45);
  const offerRescue = s >= (config.rescueOfferSeconds || 180);

  async function submit(answer) {
    setBusy(true);
    setError(false);
    try {
      const r = await api('/api/play/l1/solve', { method: 'POST', token, body: { answer } });
      if (r.me) onMe(r.me);
      if (!r.ok) setError(true);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="screen">
      <BackBar title={`Level 1  |  ${PUZZLE_NAMES[l1.puzzle.type]}`} onBack={onBack} />
      <TimerBar startedAt={l1.startedAt} hintAt={config.puzzleHintSeconds || 45} />
      <PuzzleBody puzzle={l1.puzzle} hint={hint} onSubmit={submit} busy={busy} error={error} />
      {offerRescue && (
        <TaskCard icon={LifeBuoy} tone="amber" title="Taking a while?" sub="Ask anyone nearby to scan your rescue code." onClick={onStuck} />
      )}
    </div>
  );
}

function KeyGiveScreen({ me, onBack }) {
  const t = me.l1.giveTo;
  const done = !!me.l1.deliveredAt;
  return (
    <div className="screen">
      <BackBar title="Level 1  |  Deliver your key" onBack={onBack} />
      {done ? (
        <div className="g-done">
          <CheckCircle2 size={56} aria-hidden />
          <h1>Key delivered</h1>
          <p className="lead">{t?.firstName} has unlocked Level 2 because of you.</p>
        </div>
      ) : (
        <>
          <div className="g-key">
            <span>Your key</span>
            <strong>{me.l1.key}</strong>
          </div>
          <p className="lead">
            This key is not yours. It unlocks Level 2 for <strong>{t?.firstName}</strong>. Find them at the Team {t?.teamNumber} flag.
            Their beacon is the {t?.colour?.toLowerCase()} {t?.symbolLabel}.
          </p>
          <MiniBeacon person={t} />
          <div className="consent-box">
            <Megaphone size={22} aria-hidden />
            <div>Say the word out loud. They type it into their phone, and this screen confirms it.</div>
          </div>
        </>
      )}
    </div>
  );
}

function KeyReceiveCard({ me, token, onMe }) {
  const [key, setKey] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    if (!key.trim()) return;
    setBusy(true);
    setMsg('');
    try {
      const r = await api('/api/play/l1/key', { method: 'POST', token, body: { key } });
      if (r.me) onMe(r.me);
      if (!r.ok) {
        setMsg(r.error === 'giver_not_ready' ? 'Your teammate has not solved their puzzle yet.' : 'That is not it. Ask them to say it again.');
      } else setKey('');
    } catch {
      setMsg('Could not check that. Try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <TaskCard icon={KeyRound} tone="wait" title="A teammate is bringing your key" sub="When they say it, type it here.">
      <form className="g-inline" onSubmit={submit} onClick={(e) => e.stopPropagation()}>
        <input
          className="text-input"
          value={key}
          onChange={(e) => setKey(e.target.value.toUpperCase())}
          placeholder="Type the key"
          autoCapitalize="characters"
          autoComplete="off"
          maxLength={16}
        />
        <button className="btn primary" disabled={busy || !key.trim()}>
          {busy ? <Loader2 className="spin" size={20} aria-hidden /> : <Unlock size={20} aria-hidden />} Unlock
        </button>
      </form>
      {msg && <div className="error-line">{msg}</div>}
    </TaskCard>
  );
}

// ---------- Level 2 ----------
function ScenarioBody({ scenario, onAnswer, locked }) {
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState(null);
  async function choose(i) {
    if (busy || locked) return;
    setBusy(true);
    setWrong(null);
    const r = await onAnswer(i);
    if (r && r.correct === false) setWrong(i);
    setBusy(false);
  }
  return (
    <div className="pz">
      <span className="g-chip">{scenario.area}</span>
      <h2 className="g-question">{scenario.question}</h2>
      <div className="options">
        {scenario.options.map((o, i) => (
          <button key={i} className={`option ${wrong === i ? 'wrong' : ''}`} onClick={() => choose(i)} disabled={busy || locked}>
            <span>{o}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function ScenarioScreen({ me, round, token, onMe, onBack, onDeliver }) {
  const sc = me[round];
  const [note, setNote] = useState('');
  async function answer(i) {
    try {
      const r = await api('/api/play/scenario', { method: 'POST', token, body: { round, option: i } });
      if (r.me) onMe(r.me);
      if (r.correct === false) setNote(r.attempts >= 2 ? '' : 'Not quite. You have one more try.');
      return r;
    } catch {
      setNote('Could not send that. Try again.');
      return null;
    }
  }
  return (
    <div className="screen">
      <BackBar title={`Level 2  |  Round ${round}`} onBack={onBack} />
      {sc.correct ? (
        <>
          <div className="g-done small">
            <CheckCircle2 size={44} aria-hidden />
            <h1>Right answer</h1>
          </div>
          <div className="consent-box">
            <Lightbulb size={22} aria-hidden />
            <div>{sc.why}</div>
          </div>
          {sc.giveTo ? (
            <>
              <p className="lead">Your reward goes to someone in another team. Find them and scan their code.</p>
              <button className="btn primary" onClick={onDeliver}>
                <Navigation size={20} aria-hidden /> Start the hint trail
              </button>
            </>
          ) : (
            <p className="lead">Nothing to deliver this round. Keep an eye out for people who need a rescue.</p>
          )}
        </>
      ) : (
        <>
          <ScenarioBody scenario={sc} onAnswer={answer} locked={sc.locked} />
          {note && <div className="error-line">{note}</div>}
          {sc.locked && <div className="error-line">Two tries used. A rescuer can answer this with you.</div>}
        </>
      )}
    </div>
  );
}

// ---------- QR scanning ----------
function QrScanner({ title, onCode, onClose, prefix = 'MOU' }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const busyRef = useRef(false);
  const [camError, setCamError] = useState('');
  const [manual, setManual] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const handle = useCallback(
    async (raw) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      setMsg('');
      try {
        const r = await onCode(raw);
        if (r && r.message) setMsg(r.message);
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [onCode]
  );

  useEffect(() => {
    let stream;
    let raf;
    let last = 0;
    let lastCode = '';
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        const v = videoRef.current;
        if (!v) return;
        v.srcObject = stream;
        v.setAttribute('playsinline', 'true');
        await v.play();
        const tick = (ts) => {
          raf = requestAnimationFrame(tick);
          if (ts - last < 180 || busyRef.current || v.readyState < 2) return;
          last = ts;
          const c = canvasRef.current;
          const w = 360;
          const h = Math.round((v.videoHeight / v.videoWidth) * w) || 360;
          c.width = w;
          c.height = h;
          const g = c.getContext('2d', { willReadFrequently: true });
          g.drawImage(v, 0, 0, w, h);
          const img = g.getImageData(0, 0, w, h);
          const code = jsQR(img.data, w, h, { inversionAttempts: 'dontInvert' });
          if (code?.data && code.data !== lastCode) {
            lastCode = code.data;
            setTimeout(() => {
              lastCode = '';
            }, 2500);
            if (navigator.vibrate) navigator.vibrate(60);
            handle(code.data);
          }
        };
        raf = requestAnimationFrame(tick);
      } catch {
        setCamError('Camera not available. Type the 4-digit code under their QR instead.');
      }
    })();
    return () => {
      cancelAnimationFrame(raf);
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [handle]);

  return (
    <div className="screen scanner">
      <BackBar title={title} onBack={onClose} />
      <div className="scan-box">
        {!camError ? <video ref={videoRef} muted playsInline /> : <div className="scan-off"><CameraOff size={40} aria-hidden /></div>}
        <div className="scan-frame" />
        {busy && (
          <div className="scan-busy">
            <Loader2 className="spin" size={36} aria-hidden />
          </div>
        )}
      </div>
      <canvas ref={canvasRef} hidden />
      {camError && <div className="error-line">{camError}</div>}
      {msg && <div className="error-line">{msg}</div>}
      <form
        className="g-inline"
        onSubmit={(e) => {
          e.preventDefault();
          if (/^\d{4}$/.test(manual)) handle(`${prefix}-${manual}`);
        }}
      >
        <input
          className="text-input code-input"
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={4}
          value={manual}
          onChange={(e) => setManual(e.target.value.replace(/\D/g, '').slice(0, 4))}
          placeholder="4-digit code"
        />
        <button className="btn primary" disabled={busy || manual.length !== 4}>
          Enter
        </button>
      </form>
    </div>
  );
}

function DeliveryScreen({ config, me, round, token, onMe, onBack }) {
  useTick(1000);
  const [scan, setScan] = useState(false);
  const sc = me[round];
  const t = sc.giveTo;
  const s = secondsSince(sc.createdAt);
  const step = (n) => s >= n;
  const nameAt = config.hintNameSeconds ?? 60;
  const fnAt = config.hintFunctionSeconds ?? 120;
  const pulseAt = config.hintPulseSeconds ?? 180;

  const onCode = useCallback(
    async (raw) => {
      const r = await api('/api/play/deliver', { method: 'POST', token, body: { round, code: raw } });
      if (r.me) onMe(r.me);
      if (r.ok) {
        setScan(false);
        return null;
      }
      if (r.error === 'wrong_person') return { message: `That is ${r.name}, not your person. Keep looking.` };
      if (r.error === 'unknown_code') return { message: 'That code is not in the game. Try again.' };
      return { message: 'Could not deliver. Try again.' };
    },
    [round, token, onMe]
  );

  if (scan) return <QrScanner title="Scan their code" onCode={onCode} onClose={() => setScan(false)} />;

  if (sc.deliveredAt) {
    return (
      <div className="screen">
        <BackBar title={`Round ${round}  |  Delivered`} onBack={onBack} />
        <div className="g-done">
          <CheckCircle2 size={56} aria-hidden />
          <h1>Delivered</h1>
          <p className="lead">You crossed into Team {t?.teamNumber}. Their next step is unlocked because of you.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="screen">
      <BackBar title={`Round ${round}  |  Hint trail`} onBack={onBack} />
      <p className="lead">Find this person in another team and scan their code.</p>
      <div className="trail">
        <div className="trail-step on">
          <span className="trail-n">1</span>
          <div>
            <strong>Their team and beacon</strong>
            <MiniBeacon person={t} />
          </div>
        </div>
        <div className={`trail-step ${step(nameAt) ? 'on' : ''}`}>
          <span className="trail-n">2</span>
          <div>
            <strong>First name</strong>
            <span>{step(nameAt) ? t.firstName : `Unlocks in ${Math.ceil(nameAt - s)}s`}</span>
          </div>
        </div>
        <div className={`trail-step ${step(fnAt) ? 'on' : ''}`}>
          <span className="trail-n">3</span>
          <div>
            <strong>Function and flag area</strong>
            <span>{step(fnAt) ? `${t.function}${t.area ? `, ${t.area}` : ''}` : `Unlocks in ${Math.ceil(fnAt - s)}s`}</span>
          </div>
        </div>
        <div className={`trail-step ${step(pulseAt) ? 'on' : ''}`}>
          <span className="trail-n">4</span>
          <div>
            <strong>Their phone pulses</strong>
            <span>{step(pulseAt) ? 'Their screen is asking them to hold their phone up' : `In ${Math.ceil(pulseAt - s)}s`}</span>
          </div>
        </div>
      </div>
      <div className="spacer" />
      <button className="btn primary" onClick={() => setScan(true)}>
        <ScanLine size={20} aria-hidden /> Scan their code
      </button>
    </div>
  );
}

// ---------- rescue ----------
function StuckOverlay({ me, token, onMe }) {
  const [busy, setBusy] = useState(false);
  async function cancel() {
    setBusy(true);
    try {
      const r = await api('/api/play/stuck', { method: 'POST', token, body: { on: false } });
      if (r.me) onMe(r.me);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="amber">
      <div className="amber-inner">
        <LifeBuoy size={40} aria-hidden />
        <h1>Help is on the way</h1>
        <p>Hold your phone up. Anyone from any team can scan this and solve it with you.</p>
        <div className="amber-qr">
          <QRCodeSVG value={`MOR-${me.shortCode}`} size={512} level="M" marginSize={1} />
        </div>
        <div className="amber-code">{me.shortCode}</div>
        <p className="amber-small">Asking early is how good teams work.</p>
        {!me[me.stuck?.context]?.locked && (
          <button className="btn amber-btn" onClick={cancel} disabled={busy}>
            I've got it now
          </button>
        )}
      </div>
    </div>
  );
}

function RescueSolve({ token, code, person, challenge, onDone, onBack }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [result, setResult] = useState(null);
  async function send(body) {
    setBusy(true);
    setError(false);
    try {
      const r = await api('/api/play/rescue/solve', { method: 'POST', token, body: { code, ...body } });
      if (r.ok) setResult(r);
      else setError(true);
      return r.ok ? { correct: true } : { correct: false };
    } finally {
      setBusy(false);
    }
  }
  if (result) {
    return (
      <div className="screen">
        <BackBar title="Rescue" onBack={onDone} />
        <div className="g-done">
          <HeartHandshake size={56} aria-hidden />
          <h1>You rescued {person.firstName}</h1>
          <p className="lead">Their game carries on. That counts on the big screen.</p>
          {result.why && <div className="consent-box"><Lightbulb size={22} aria-hidden /><div>{result.why}</div></div>}
        </div>
        <button className="btn primary" onClick={onDone}>Done</button>
      </div>
    );
  }
  return (
    <div className="screen">
      <BackBar title={`Rescuing ${person.firstName}`} onBack={onBack} />
      <p className="lead">Solve it together. Talk it through with {person.firstName}.</p>
      {challenge.context === 'l1' ? (
        <PuzzleBody puzzle={challenge.puzzle} hint={false} onSubmit={(answer) => send({ answer })} busy={busy} error={error} />
      ) : (
        <>
          <ScenarioBody scenario={challenge.scenario} onAnswer={(i) => send({ option: i })} />
          {error && <div className="error-line">Not that one. Try another.</div>}
        </>
      )}
    </div>
  );
}

function RescuerScreen({ token, onBack }) {
  const [data, setData] = useState(null);
  const [mode, setMode] = useState(null); // null | 'scan' | { mission } | { rescue }
  const load = useCallback(async () => {
    try {
      setData(await api('/api/play/rescuer', { token, retries: 0 }));
    } catch {
      /* keep last */
    }
  }, [token]);
  useEffect(() => {
    load();
    const id = setInterval(load, 4000);
    return () => clearInterval(id);
  }, [load]);

  const onRescueCode = useCallback(
    async (raw) => {
      const code = (String(raw).match(/(\d{4})/) || [])[1];
      if (!code) return { message: 'That is not a game code.' };
      const r = await api('/api/play/rescue/start', { method: 'POST', token, body: { code } });
      if (!r.ok) {
        if (r.error === 'nothing_to_solve') return { message: `${r.name} has nothing to solve right now. They may be waiting on a delivery.` };
        if (r.error === 'self') return { message: 'That is your own code.' };
        return { message: 'That code is not in the game.' };
      }
      setMode({ rescue: { code, person: r.person, challenge: r.challenge } });
      return null;
    },
    [token]
  );

  const mission = mode?.mission;
  const onMissionCode = useCallback(
    async (raw) => {
      const r = await api('/api/play/mission', { method: 'POST', token, body: { missionId: mission.id, code: raw } });
      if (r.ok) {
        setMode(null);
        load();
        return null;
      }
      if (r.error === 'wrong_person') return { message: `That is ${r.name}, not ${mission.target.firstName}.` };
      if (r.error === 'already_done') {
        setMode(null);
        load();
        return { message: 'Someone else completed this one.' };
      }
      return { message: 'That code is not in the game.' };
    },
    [token, mission, load]
  );

  if (mode === 'scan') return <QrScanner title="Scan a rescue code" prefix="MOR" onCode={onRescueCode} onClose={() => setMode(null)} />;
  if (mode?.rescue) {
    return (
      <RescueSolve
        token={token}
        code={mode.rescue.code}
        person={mode.rescue.person}
        challenge={mode.rescue.challenge}
        onDone={() => {
          setMode(null);
          load();
        }}
        onBack={() => setMode(null)}
      />
    );
  }
  if (mission) return <QrScanner title={`Deliver to ${mission.target.firstName}`} onCode={onMissionCode} onClose={() => setMode(null)} />;

  return (
    <div className="screen">
      <BackBar title="Rescuer mode" onBack={onBack} />
      <div className="g-stat-row">
        <div className="g-stat amber-tint">
          <strong>{data ? data.stuckCount : '-'}</strong>
          <span>amber screens</span>
        </div>
        <div className="g-stat">
          <strong>{data ? data.rescues : '-'}</strong>
          <span>your rescues</span>
        </div>
      </div>
      <button className="btn primary" onClick={() => setMode('scan')}>
        <ScanLine size={20} aria-hidden /> Scan a rescue code
      </button>
      {data?.busiest?.length > 0 && (
        <>
          <div className="g-section">Most amber screens</div>
          {data.busiest.map((b) => (
            <div key={b.number} className="g-flag" style={{ '--team': b.hex }}>
              <span className="g-flag-dot" />
              <strong>Team {b.number}</strong>
              <span>{b.area}</span>
              <em>{b.count}</em>
            </div>
          ))}
        </>
      )}
      {data?.missions?.length > 0 && (
        <>
          <div className="g-section">Bonus missions</div>
          {data.missions.map((m) => (
            <TaskCard
              key={m.id}
              icon={Gift}
              title={`Deliver to ${m.target.firstName}`}
              sub={`Team ${m.target.teamNumber}, ${m.target.colour} ${m.target.symbolLabel}${m.target.area ? `, ${m.target.area}` : ''}`}
              onClick={() => setMode({ mission: m })}
            />
          ))}
        </>
      )}
      {data && !data.stuckCount && !data.missions?.length && <p className="lead">Nobody needs help right now. Keep an eye out for amber screens.</p>}
    </div>
  );
}

// ---------- overlays ----------
function ConnectionOverlay({ me, seconds, onClose }) {
  useTick(500);
  const left = Math.max(0, Math.ceil(seconds - secondsSince(me.connection.at)));
  useEffect(() => {
    if (left <= 0) onClose();
  }, [left, onClose]);
  return (
    <div className="g-overlay" onClick={onClose}>
      <div className="g-connect">
        <Handshake size={40} aria-hidden />
        <div className="g-connect-with">You and {firstName(me.connection.withName)}</div>
        <h1>Ask each other:</h1>
        <p className="g-connect-q">{me.connection.prompt}</p>
        <div className="g-connect-timer">{left}s</div>
      </div>
    </div>
  );
}
const firstName = (n = '') => n.trim().split(/\s+/)[0];

// ---------- manifesto + final ----------
function ManifestoInput({ config, me, token, onMe }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setMsg('');
    try {
      const r = await api('/api/play/manifesto', { method: 'POST', token, body: { text } });
      if (r.me) onMe(r.me);
    } catch (err) {
      setMsg(err.body?.error === 'too_long' ? 'Keep it to 8 words.' : 'Could not send. Try again.');
    } finally {
      setBusy(false);
    }
  }
  if (me.manifesto) {
    return (
      <TaskCard icon={PenLine} tone="done" title="Your line is in" sub={`"${config.manifestoPrompt.replace('…', '')} ${me.manifesto.text}"`} />
    );
  }
  return (
    <TaskCard icon={PenLine} tone="go" title="Finish the line" sub="Up to 8 words. The AI weaves everyone's into one HOH manifesto.">
      <form className="g-manifesto" onSubmit={submit} onClick={(e) => e.stopPropagation()}>
        <label>{config.manifestoPrompt}</label>
        <input className="text-input" value={text} onChange={(e) => setText(e.target.value)} maxLength={80} placeholder="your words" />
        <div className="g-words">
          <span className={words > 8 ? 'over' : ''}>{words}/8 words</span>
          <button className="btn primary" disabled={busy || !words || words > 8}>
            {busy ? <Loader2 className="spin" size={18} aria-hidden /> : <Send size={18} aria-hidden />} Send
          </button>
        </div>
      </form>
      {msg && <div className="error-line">{msg}</div>}
    </TaskCard>
  );
}

function HoldScreen({ me, token }) {
  const [holding, setHolding] = useState(false);
  const holdingRef = useRef(false);
  const set = useCallback(
    (h) => {
      if (holdingRef.current === h) return;
      holdingRef.current = h;
      setHolding(h);
      const socket = getSocket();
      if (socket.connected) socket.emit('hold', { holding: h });
      else api('/api/play/hold', { method: 'POST', token, body: { holding: h }, retries: 0 }).catch(() => {});
      if (h && navigator.vibrate) navigator.vibrate(40);
    },
    [token]
  );
  useEffect(() => {
    const up = () => set(false);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    window.addEventListener('blur', up);
    return () => {
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      window.removeEventListener('blur', up);
      set(false);
    };
  }, [set]);

  if (me.finalComplete) {
    return (
      <div className="screen center">
        <Sparkles size={56} className="gold" aria-hidden />
        <h1>HOH is complete</h1>
        <p className="lead">Look up at the screen. Every tile is someone in this amphitheater.</p>
      </div>
    );
  }
  return (
    <div className="screen center hold-screen" onContextMenu={(e) => e.preventDefault()}>
      <h1>Together, now</h1>
      <p className="lead">Press and hold until the logo is complete.</p>
      <button
        className={`hold-btn ${holding ? 'on' : ''}`}
        onPointerDown={(e) => {
          e.preventDefault();
          set(true);
        }}
        onPointerUp={() => set(false)}
        onPointerLeave={() => set(false)}
      >
        <Fingerprint size={64} aria-hidden />
        <span>{holding ? 'Keep holding' : 'Press and hold to complete HOH'}</span>
      </button>
    </div>
  );
}

function ManifestoReveal({ config, me }) {
  return (
    <div className="screen center">
      <Sparkles size={40} className="gold" aria-hidden />
      <div className="g-section">The HOH learning manifesto</div>
      <div className="g-manifesto-lines">
        {(me.manifestoLines || []).map((l, i) => (
          <p key={i} style={{ animationDelay: `${i * 0.35}s` }}>
            {l}
          </p>
        ))}
      </div>
      {me.stage === 'launch' && <div className="g-launch">{config.launchTitle}</div>}
      <p className="qr-hint">Take a screenshot to keep it.</p>
    </div>
  );
}

// ---------- the game screen ----------
function GameScreen({ config, me, token, onMe }) {
  syncServerClock(me);
  const [screen, setScreen] = useState(null); // { name, round }
  const [hideConnection, setHideConnection] = useState(null);
  useWakeLock(true);
  useTick(2000);

  useEffect(() => {
    const id = setInterval(() => getSocket().emit('ping:me'), 20000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (me.sought && navigator.vibrate) navigator.vibrate([200, 100, 200]);
  }, [me.sought]);

  async function stuck() {
    try {
      const r = await api('/api/play/stuck', { method: 'POST', token, body: { on: true } });
      if (r.me) onMe(r.me);
    } catch {
      /* ignore */
    }
  }

  const stage = me.stage;
  const go = (name, round) => setScreen({ name, round });
  const back = () => setScreen(null);

  if (me.absent) {
    return (
      <div className="screen center">
        <h1>You are marked as away</h1>
        <p className="lead">If you are back, please tell a marshal or the help desk.</p>
      </div>
    );
  }
  if (stage === 'final') return <HoldScreen me={me} token={token} />;
  if (stage === 'manifesto' || stage === 'launch') return <ManifestoReveal config={config} me={me} />;
  if (me.stuck) return <StuckOverlay me={me} token={token} onMe={onMe} />;
  if (me.connection && hideConnection !== me.connection.at && secondsSince(me.connection.at) < (config.connectionPromptSeconds || 20)) {
    return <ConnectionOverlay me={me} seconds={config.connectionPromptSeconds || 20} onClose={() => setHideConnection(me.connection.at)} />;
  }

  // full-screen tasks
  if (screen?.name === 'puzzle' && me.l1?.puzzle && !me.l1.solved)
    return <PuzzleScreen config={config} me={me} token={token} onMe={onMe} onBack={back} onStuck={stuck} />;
  if ((screen?.name === 'giveKey' || (screen?.name === 'puzzle' && me.l1?.solved)) && me.l1?.giveTo) return <KeyGiveScreen me={me} onBack={back} />;
  if (screen?.name === 'scenario' && me[screen.round]) {
    return (
      <ScenarioScreen me={me} round={screen.round} token={token} onMe={onMe} onBack={back} onDeliver={() => go('deliver', screen.round)} />
    );
  }
  if (screen?.name === 'deliver' && me[screen.round]?.giveTo)
    return <DeliveryScreen config={config} me={me} round={screen.round} token={token} onMe={onMe} onBack={back} />;
  if (screen?.name === 'rescuer') return <RescuerScreen token={token} onBack={back} />;

  // ---------- home ----------
  const st = ['join', 'formation', 'huddle', 'level1', 'roundA', 'roundB'].indexOf(stage);
  const tasks = [];
  const l1 = me.l1;
  if (st >= 3 && l1) {
    if (l1.puzzle && !l1.solved) tasks.push(<TaskCard key="pz" icon={Puzzle} title="Level 1: solve your puzzle" sub="The answer is a key for a teammate." onClick={() => go('puzzle')} />);
    if (l1.solved && l1.giveTo && !l1.deliveredAt)
      tasks.push(<TaskCard key="gk" icon={KeyRound} title={`Deliver your key to ${l1.giveTo.firstName}`} sub={`Team ${l1.giveTo.teamNumber} flag, ${l1.giveTo.colour?.toLowerCase()} ${l1.giveTo.symbolLabel}`} onClick={() => go('giveKey')} />);
    if (l1.expecting && !l1.receivedAt && !l1.released) tasks.push(<KeyReceiveCard key="rk" me={me} token={token} onMe={onMe} />);
  }
  for (const R of ['A', 'B']) {
    const sc = me[R];
    if (!sc) continue;
    if (sc.unlocked && !sc.correct) tasks.push(<TaskCard key={`s${R}`} icon={MessageSquareText} title={`Round ${R}: answer a scenario`} sub="Get it right to earn a delivery for another team." onClick={() => go('scenario', R)} />);
    if (sc.correct && sc.giveTo && !sc.deliveredAt)
      tasks.push(<TaskCard key={`d${R}`} icon={Navigation} title={`Round ${R}: deliver to Team ${sc.giveTo.teamNumber}`} sub="Follow the hint trail, then scan their code." onClick={() => go('deliver', R)} />);
    if (sc.handedToMission && !sc.deliveredAt) tasks.push(<TaskCard key={`m${R}`} icon={Gift} tone="wait" title={`Round ${R}: handed to a rescuer`} sub="A rescuer is making your delivery so nobody is left waiting." />);
    if (sc.expectingDelivery && !sc.receivedAt && !sc.released && (R === 'A' ? st >= 4 : st >= 5))
      tasks.push(<TaskCard key={`w${R}`} icon={Users} tone="wait" title="Someone from another team is coming to find you" sub="Keep your beacon visible and your code ready." />);
  }
  if (st === 3 && l1 && (l1.receivedAt || l1.released) && !me.A) tasks.push(<TaskCard key="wa" icon={Clock} tone="wait" title="Level 2 unlocked" sub="Round A starts soon." />);
  if (st === 4 && me.A && (me.A.receivedAt || me.A.released) && me.B && !me.B.unlocked) tasks.push(<TaskCard key="wb" icon={Clock} tone="wait" title="Round B unlocked" sub="Round B starts soon." />);
  if (st >= 4 && me.A && !me.A.unlocked) tasks.push(<TaskCard key="wk" icon={Clock} tone="wait" title="Waiting for your Level 1 key" sub="A teammate is bringing it. Ask a marshal if it is taking long." />);

  const playing = st >= 3;
  return (
    <div className="screen home">
      {me.sought && (
        <div className="g-sought">
          <Radar size={22} aria-hidden /> Someone is looking for you. Hold your phone up.
        </div>
      )}
      <div className="home-top">
        <Beacon beacon={me.beacon} />
      </div>
      {(stage === 'formation' || stage === 'huddle') && (
        <>
          <div className="g-team-line">{me.team?.profile}</div>
          {me.team?.area && (
            <div className="g-flag-where">
              <Flag size={18} aria-hidden /> Your flag: Team {me.team.number}, {me.team.area}
            </div>
          )}
          {stage === 'huddle' && (
            <div className="consent-box">
              <MessagesSquare size={22} aria-hidden />
              <div>60-second hello. Name, what you do, and one thing you want to learn this year.</div>
            </div>
          )}
        </>
      )}
      {playing && (
        <div className="g-progress">
          <ProgressDots n={me.events} />
          <span>{me.fullyConnected ? 'Fully connected' : `${me.events} of 6 connections`}</span>
          {me.rescues > 0 && (
            <span className="g-badge">
              <HeartHandshake size={14} aria-hidden /> Rescuer x{me.rescues}
            </span>
          )}
        </div>
      )}
      {tasks}
      {me.fullyConnected && <ManifestoInput config={config} me={me} token={token} onMe={onMe} />}
      {playing && (
        <TaskCard
          icon={HeartHandshake}
          tone={me.fullyConnected ? 'go' : 'quiet'}
          title={me.fullyConnected ? 'Rescuer mode' : 'Help someone'}
          sub="Scan an amber screen or take a bonus mission."
          onClick={() => go('rescuer')}
        />
      )}
      <MyCode me={me} compact={playing} />
      {playing && (
        <button className="btn ghost" onClick={stuck}>
          <LifeBuoy size={20} aria-hidden /> I'm stuck
        </button>
      )}
    </div>
  );
}

// ============================== led/LedApp.js ==============================
// The show laptop screen. Join: constellation of arrivals + QR panel. Formation and huddle:
// the constellation splits into team blocks. Gameplay: the HOH logo mosaic made of everyone's
// faces, brightening with every handover. Final: hold meter, completion burst, zoom tour.
// Then the manifesto and the fair launch.

const LED_TOP_BAR = 64;
const LINK_MIN_SHARED = 2; // persistent gold link when 2+ profile answers match
const LINKS_PER_NODE = 3;
const LABEL_LIMIT = 160;
const NEW_LABEL_MS = 8000;
const LOGO_SRC = '/hoh-logo.png';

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

function hexToRgba(hex, a) {
  const h = (hex || '#888888').replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function teamGrid(count, w, h) {
  const cols = count <= 5 ? count : count <= 10 ? 5 : count <= 12 ? 6 : count <= 15 ? 5 : 5;
  const rows = Math.max(1, Math.ceil(count / cols));
  const top = LED_TOP_BAR + 14;
  const margin = Math.max(16, w * 0.012);
  const gutter = rows > 3 ? 10 : 14;
  const cellW = (w - margin * 2 - gutter * (cols - 1)) / cols;
  const cellH = (h - top - margin - gutter * (rows - 1)) / rows;
  return (i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    return { x: margin + col * (cellW + gutter), y: top + row * (cellH + gutter), w: cellW, h: cellH };
  };
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ---------- logo mask for the mosaic ----------
// Pixels outside the logo are found by flood-filling transparent pixels from the image edge.
// Everything else (strokes, and transparent areas the logo encloses) belongs to the logo.
function buildLogoCells(img, targetTiles) {
  const SW = 640;
  const SH = Math.round((img.naturalHeight / img.naturalWidth) * SW);
  const c = document.createElement('canvas');
  c.width = SW;
  c.height = SH;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, SW, SH);
  const d = g.getImageData(0, 0, SW, SH).data;
  const N = SW * SH;
  const outside = new Uint8Array(N);
  const transparent = (i) => d[i * 4 + 3] < 40;
  const stack = [];
  for (let x = 0; x < SW; x++) {
    stack.push(x, (SH - 1) * SW + x);
  }
  for (let y = 0; y < SH; y++) {
    stack.push(y * SW, y * SW + SW - 1);
  }
  while (stack.length) {
    const i = stack.pop();
    if (outside[i] || !transparent(i)) continue;
    outside[i] = 1;
    const x = i % SW;
    const y = (i / SW) | 0;
    if (x > 0) stack.push(i - 1);
    if (x < SW - 1) stack.push(i + 1);
    if (y > 0) stack.push(i - SW);
    if (y < SH - 1) stack.push(i + SW);
  }
  let area = 0;
  for (let i = 0; i < N; i++) if (!outside[i]) area++;
  const cell = Math.max(3, Math.sqrt(area / targetTiles));
  const cols = Math.floor(SW / cell);
  const rows = Math.floor(SH / cell);
  const cells = [];
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      let inside = 0;
      let total = 0;
      let R = 0;
      let G = 0;
      let B = 0;
      const x0 = Math.floor(col * cell);
      const y0 = Math.floor(r * cell);
      const x1 = Math.floor((col + 1) * cell);
      const y1 = Math.floor((r + 1) * cell);
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = y * SW + x;
          total++;
          if (outside[i]) continue;
          inside++;
          if (transparent(i)) {
            R += 255;
            G += 255;
            B += 255;
          } else {
            const a = d[i * 4 + 3] / 255;
            R += d[i * 4] * a + 255 * (1 - a);
            G += d[i * 4 + 1] * a + 255 * (1 - a);
            B += d[i * 4 + 2] * a + 255 * (1 - a);
          }
        }
      }
      if (inside / total >= 0.5) {
        const rr = R / inside;
        const gg = G / inside;
        const bb = B / inside;
        cells.push({ col, row: r, rgb: [rr, gg, bb], lum: (0.299 * rr + 0.587 * gg + 0.114 * bb) / 255 });
      }
    }
  }
  return { cols, rows, cells };
}

function placeholderLogo() {
  const c = document.createElement('canvas');
  c.width = 1000;
  c.height = 800;
  const g = c.getContext('2d');
  g.fillStyle = '#2a3b5f';
  roundRect(g, 120, 60, 760, 560, 90);
  g.fill();
  g.fillStyle = '#ffffff';
  roundRect(g, 170, 110, 660, 460, 60);
  g.fill();
  g.fillStyle = '#2a3b5f';
  g.font = '900 260px Georgia, serif';
  g.textAlign = 'center';
  g.fillText('HOH', 500, 450);
  g.fillRect(60, 660, 880, 110);
  const img = new Image();
  img.src = c.toDataURL();
  return img;
}

// seeded shuffle so the tile layout stays stable between refreshes
function seededOrder(n, seed = 7) {
  const a = Array.from({ length: n }, (_, i) => i);
  let s = seed;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------- mosaic ----------
const CP = 24; // buffer pixels per tile

function MosaicView({ tilesRef, apiRef, game, teams, config, region }) {
  const canvasRef = useRef(null);
  const st = useRef({
    grid: null,
    order: null,
    owners: [],
    ownerCells: new Map(),
    buffer: null,
    bctx: null,
    imgs: new Map(),
    cam: { scale: 1, cx: 0.5, cy: 0.5 },
    camFrom: null,
    camTo: null,
    camT0: 0,
    camDur: 1,
    tourStep: 0,
    nextTourAt: 0,
    burstAt: 0,
    lastComplete: false,
    teamFilter: null,
  });
  const gameRef = useRef(game);
  const regionRef = useRef(region);
  const teamsRef = useRef(teams);
  gameRef.current = game;
  regionRef.current = region;
  teamsRef.current = teams;

  // ---- tile rendering into the buffer ----
  const initialsOf = (name = '') => {
    const p = name.trim().split(/\s+/);
    return ((p[0]?.[0] || '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
  };

  const drawTileInto = useCallback((ctx, cellObj, tile, x, y, size, img) => {
    ctx.fillStyle = '#0c0d12';
    ctx.fillRect(x, y, size, size);
    const pad = Math.max(0.5, size * 0.035);
    const L = tile ? tile.level : 0;
    const [r, g, b] = cellObj.rgb;
    if (!tile || L <= 0) {
      // faint grey outline, the logo silhouette barely visible
      ctx.fillStyle = `rgba(${r},${g},${b},0.07)`;
      ctx.fillRect(x + pad, y + pad, size - pad * 2, size - pad * 2);
      ctx.strokeStyle = 'rgba(255,255,255,0.10)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x + pad + 0.5, y + pad + 0.5, size - pad * 2 - 1, size - pad * 2 - 1);
      return;
    }
    const s = size - pad * 2;
    if (img) {
      ctx.drawImage(img, x + pad, y + pad, s, s);
    } else {
      ctx.fillStyle = tile.hex || '#5a5f6e';
      ctx.fillRect(x + pad, y + pad, s, s);
      if (s >= 14) {
        ctx.fillStyle = 'rgba(255,255,255,0.92)';
        ctx.font = `800 ${Math.round(s * 0.42)}px Poppins, Inter, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(initialsOf(tile.name), x + size / 2, y + size / 2 + 1);
      }
    }
    // tint toward the logo colour at this position: dark logo areas multiply toward
    // the brand colour, light areas lift toward white, so the logo reads from a distance
    if (cellObj.lum < 0.75) {
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(x + pad, y + pad, s, s);
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = `rgba(${r},${g},${b},0.35)`;
      ctx.fillRect(x + pad, y + pad, s, s);
    } else {
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = `rgba(${r},${g},${b},0.45)`;
      ctx.fillRect(x + pad, y + pad, s, s);
      ctx.globalCompositeOperation = 'source-over';
    }
    // brightness: each of six handovers adds a sixth
    if (L < 1) {
      ctx.fillStyle = `rgba(8,9,12,${0.78 * (1 - L)})`;
      ctx.fillRect(x + pad, y + pad, s, s);
    }
  }, []);

  const renderCell = useCallback(
    (k) => {
      const S = st.current;
      if (!S.grid || !S.bctx) return;
      const cellObj = S.grid.cells[k];
      const ownerId = S.cellOwner ? S.cellOwner[k] : null;
      const tile = ownerId ? tilesRef.current.get(ownerId) : null;
      const img = tile && tile.hasSelfie ? S.imgs.get(tile.id) : null;
      drawTileInto(S.bctx, cellObj, tile, cellObj.col * CP, cellObj.row * CP, CP, img && img.complete && img.naturalWidth ? img : null);
    },
    [drawTileInto, tilesRef]
  );

  const ensureImage = useCallback(
    (tile) => {
      const S = st.current;
      if (!tile.hasSelfie) {
        S.imgs.delete(tile.id);
        return;
      }
      if (S.imgs.has(tile.id)) return;
      const img = new Image();
      img.onload = () => (S.ownerCells.get(tile.id) || []).forEach(renderCell);
      img.src = selfieUrl(tile.id);
      S.imgs.set(tile.id, img);
    },
    [renderCell]
  );

  const assignOwners = useCallback(() => {
    const S = st.current;
    if (!S.grid) return;
    const ids = [...tilesRef.current.keys()];
    S.owners = ids;
    S.ownerCells = new Map();
    S.cellOwner = new Array(S.grid.cells.length).fill(null);
    if (ids.length) {
      S.order.forEach((cellIdx, k) => {
        const id = ids[k % ids.length];
        S.cellOwner[cellIdx] = id;
        if (!S.ownerCells.has(id)) S.ownerCells.set(id, []);
        S.ownerCells.get(id).push(cellIdx);
      });
    }
    for (const t of tilesRef.current.values()) ensureImage(t);
    S.grid.cells.forEach((_, k) => renderCell(k));
  }, [ensureImage, renderCell, tilesRef]);

  // ---- public api for live tile updates ----
  useEffect(() => {
    apiRef.current = {
      update(batch) {
        const S = st.current;
        let newcomer = false;
        for (const t of batch) {
          const prev = tilesRef.current.get(t.id);
          if (!prev) newcomer = true;
          tilesRef.current.set(t.id, t);
          if (!prev || prev.hasSelfie !== t.hasSelfie) {
            S.imgs.delete(t.id);
            ensureImage(t);
          }
        }
        if (newcomer) assignOwners();
        else for (const t of batch) (S.ownerCells.get(t.id) || []).forEach(renderCell);
      },
      all() {
        st.current.imgs.clear();
        assignOwners();
      },
    };
    return () => {
      apiRef.current = null;
    };
  }, [apiRef, assignOwners, ensureImage, renderCell, tilesRef]);

  // ---- build the grid from the logo ----
  useEffect(() => {
    let cancelled = false;
    const build = (img) => {
      if (cancelled) return;
      const grid = buildLogoCells(img, config?.mosaicTiles || 2400);
      const S = st.current;
      S.grid = grid;
      S.cellIndex = null;
      S.order = seededOrder(grid.cells.length);
      S.buffer = document.createElement('canvas');
      S.buffer.width = grid.cols * CP;
      S.buffer.height = grid.rows * CP;
      S.bctx = S.buffer.getContext('2d');
      assignOwners();
    };
    const img = new Image();
    img.onload = () => build(img);
    img.onerror = () => {
      const ph = placeholderLogo();
      ph.onload = () => build(ph);
    };
    img.src = LOGO_SRC;
    return () => {
      cancelled = true;
    };
  }, [assignOwners, config?.mosaicTiles]);

  // ---- draw loop: fit, camera, deep zoom, tour, burst ----
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    let raf;
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);
    const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

    const setCam = (to, dur) => {
      const S = st.current;
      S.camFrom = { ...S.cam };
      S.camTo = to;
      S.camT0 = performance.now();
      S.camDur = dur;
    };

    const draw = () => {
      raf = requestAnimationFrame(draw);
      const S = st.current;
      const W = window.innerWidth;
      const H = window.innerHeight;
      const g = gameRef.current || {};
      const reg = regionRef.current || { top: LED_TOP_BAR, bottom: H };
      ctx.fillStyle = '#07080b';
      ctx.fillRect(0, 0, W, H);
      const bg = ctx.createRadialGradient(W / 2, H * 0.45, 0, W / 2, H * 0.45, Math.max(W, H) * 0.8);
      bg.addColorStop(0, 'rgba(26,20,16,0.9)');
      bg.addColorStop(1, 'rgba(7,8,11,0)');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);
      if (!S.grid || !S.buffer) return;

      const now = performance.now();
      // completion burst + tour
      if (g.finalComplete && !S.lastComplete) {
        S.burstAt = now;
        S.nextTourAt = now + 3500;
        S.tourStep = 0;
      }
      S.lastComplete = !!g.finalComplete;
      const tour = g.tour || { mode: 'auto' };
      S.teamFilter = null;
      if (g.finalComplete) {
        if (tour.mode === 'overview') {
          if (!S.camTo || S.camTo.scale !== 1) setCam({ scale: 1, cx: 0.5, cy: 0.5 }, 1800);
        } else if (tour.mode === 'team') {
          S.teamFilter = (teamsRef.current || []).find((t) => t.number === tour.team)?.id || null;
          if (!S.camTo || S.camTo.scale !== 1.08) setCam({ scale: 1.08, cx: 0.5, cy: 0.5 }, 1500);
        } else if (tour.mode === 'auto' && now >= S.nextTourAt) {
          S.tourStep++;
          if (S.tourStep % 5 === 0) {
            setCam({ scale: 1, cx: 0.5, cy: 0.5 }, 2600);
            S.nextTourAt = now + 5200;
          } else {
            // glide to a random face
            const faces = S.grid.cells.map((c, k) => k).filter((k) => {
              const id = S.cellOwner?.[k];
              return id && tilesRef.current.get(id)?.hasSelfie;
            });
            const k = faces.length ? faces[Math.floor(Math.random() * faces.length)] : Math.floor(Math.random() * S.grid.cells.length);
            const c = S.grid.cells[k];
            setCam({ scale: 3.5 + Math.random() * 3, cx: (c.col + 0.5) / S.grid.cols, cy: (c.row + 0.5) / S.grid.rows }, 3600);
            S.nextTourAt = now + 6200;
          }
        }
      } else if (S.cam.scale !== 1 && !S.camTo) {
        setCam({ scale: 1, cx: 0.5, cy: 0.5 }, 1200);
      }
      if (S.camTo) {
        const t = Math.min(1, (now - S.camT0) / S.camDur);
        const e = ease(t);
        // zoom out a little mid-flight for long glides
        S.cam = {
          scale: S.camFrom.scale + (S.camTo.scale - S.camFrom.scale) * e,
          cx: S.camFrom.cx + (S.camTo.cx - S.camFrom.cx) * e,
          cy: S.camFrom.cy + (S.camTo.cy - S.camFrom.cy) * e,
        };
        if (t >= 1) S.camTo = null;
      }

      // fit the buffer into the region
      const pad = 24;
      const rw = W - pad * 2;
      const rh = reg.bottom - reg.top - pad * 2;
      const fit = Math.min(rw / S.buffer.width, rh / S.buffer.height);
      const baseW = S.buffer.width * fit;
      const baseH = S.buffer.height * fit;
      const ox = (W - baseW) / 2;
      const oy = reg.top + pad + (rh - baseH) / 2;
      const sc = S.cam.scale;
      // screen = o + (p - c*base) * sc + base/2   where p in [0, base]
      const toScreenX = (px) => ox + baseW / 2 + (px - S.cam.cx * baseW) * sc;
      const toScreenY = (py) => oy + baseH / 2 + (py - S.cam.cy * baseH) * sc;

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, reg.top, W, reg.bottom - reg.top);
      ctx.clip();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(S.buffer, toScreenX(0), toScreenY(0), baseW * sc, baseH * sc);

      const cellScreen = CP * fit * sc;
      // deep zoom: redraw visible tiles from the full selfie for sharp faces
      if (cellScreen > 36) {
        const c0 = Math.max(0, Math.floor(((0 - toScreenX(0)) / (baseW * sc)) * S.grid.cols));
        const c1 = Math.min(S.grid.cols, Math.ceil(((W - toScreenX(0)) / (baseW * sc)) * S.grid.cols));
        const r0 = Math.max(0, Math.floor(((reg.top - toScreenY(0)) / (baseH * sc)) * S.grid.rows));
        const r1 = Math.min(S.grid.rows, Math.ceil(((reg.bottom - toScreenY(0)) / (baseH * sc)) * S.grid.rows));
        if (!S.cellIndex) {
          S.cellIndex = new Map(S.grid.cells.map((c, k) => [`${c.col},${c.row}`, k]));
        }
        for (let r = r0; r < r1; r++) {
          for (let c = c0; c < c1; c++) {
            const k = S.cellIndex.get(`${c},${r}`);
            if (k === undefined) continue;
            const id = S.cellOwner?.[k];
            const tile = id ? tilesRef.current.get(id) : null;
            const img = tile?.hasSelfie ? S.imgs.get(id) : null;
            drawTileInto(ctx, S.grid.cells[k], tile, toScreenX(c * CP * fit), toScreenY(r * CP * fit), cellScreen, img?.complete && img.naturalWidth ? img : null);
          }
        }
      }

      // team highlight (console "jump to team")
      if (S.teamFilter) {
        ctx.fillStyle = 'rgba(7,8,11,0.62)';
        S.grid.cells.forEach((c, k) => {
          const id = S.cellOwner?.[k];
          const t = id ? tilesRef.current.get(id) : null;
          if (t && t.teamId === S.teamFilter) return;
          ctx.fillRect(toScreenX(c.col * CP * fit), toScreenY(c.row * CP * fit), cellScreen + 0.5, cellScreen + 0.5);
        });
      }

      // sparkles on fully lit tiles
      for (let i = 0; i < 4; i++) {
        const k = Math.floor(Math.random() * S.grid.cells.length);
        const id = S.cellOwner?.[k];
        const t = id ? tilesRef.current.get(id) : null;
        if (!t || t.level < 1) continue;
        const c = S.grid.cells[k];
        const x = toScreenX((c.col + 0.5) * CP * fit);
        const y = toScreenY((c.row + 0.5) * CP * fit);
        const s = Math.max(4, cellScreen * 0.45);
        ctx.strokeStyle = 'rgba(255,236,170,0.85)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(x - s, y);
        ctx.lineTo(x + s, y);
        ctx.moveTo(x, y - s);
        ctx.lineTo(x, y + s);
        ctx.stroke();
      }
      ctx.restore();

      // completion burst
      if (S.burstAt && now - S.burstAt < 3000) {
        const t = (now - S.burstAt) / 3000;
        ctx.fillStyle = `rgba(255,240,200,${0.55 * (1 - t) * (1 - t)})`;
        ctx.fillRect(0, 0, W, H);
        ctx.strokeStyle = `rgba(232,185,35,${0.9 * (1 - t)})`;
        ctx.lineWidth = 6 * (1 - t) + 1;
        ctx.beginPath();
        ctx.arc(W / 2, (reg.top + reg.bottom) / 2, t * Math.max(W, H) * 0.7, 0, Math.PI * 2);
        ctx.stroke();
      }
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, [drawTileInto, tilesRef]);

  return <canvas ref={canvasRef} className="led-canvas" />;
}

// ---------- the LED app ----------
function LedApp() {
  const canvasRef = useRef(null);
  const nodesRef = useRef([]);
  const byIdRef = useRef(new Map());
  const linksRef = useRef([]);
  const flashRef = useRef([]);
  const starsRef = useRef([]);
  const qrOpenRef = useRef(true);
  const linkTimer = useRef(null);
  const teamsRef = useRef([]);
  const memberIdx = useRef(new Map());
  const modeRef = useRef('join');
  const teamModeAt = useRef(0);
  const tilesRef = useRef(new Map());
  const mosaicApi = useRef(null);
  const dims = useRef({ w: window.innerWidth, h: window.innerHeight });

  const [config, setConfig] = useState(null);
  const [stats, setStats] = useState({ joined: 0, selfies: 0 });
  const [game, setGame] = useState(null);
  const [teams, setTeams] = useState([]);
  const [online, setOnline] = useState(false);
  const [qrOpen, setQrOpen] = useState(true);
  const [fullscreen, setFullscreen] = useState(!!document.fullscreenElement);
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  const [formingBanner, setFormingBanner] = useState(false);

  const stage = game?.stage || config?.event?.stage || 'join';
  const mode = stage === 'join' ? 'join' : stage === 'formation' || stage === 'huddle' ? 'teams' : 'mosaic';

  useEffect(() => {
    qrOpenRef.current = qrOpen && mode === 'join';
  }, [qrOpen, mode]);

  useEffect(() => {
    const prev = modeRef.current;
    modeRef.current = mode;
    if (mode === 'teams' && prev !== 'teams') {
      teamModeAt.current = performance.now();
      for (const n of nodesRef.current) {
        n.vx += (Math.random() - 0.5) * 160;
        n.vy += (Math.random() - 0.5) * 160;
      }
      setFormingBanner(true);
      const t = setTimeout(() => setFormingBanner(false), 4200);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [mode]);

  const setTeamsAll = useCallback((list) => {
    teamsRef.current = list;
    const m = new Map();
    list.forEach((t, ti) => t.memberIds.forEach((id, k) => m.set(id, { ti, k, n: t.memberIds.length, hex: t.hex, teamId: t.id })));
    memberIdx.current = m;
    setTeams(list);
  }, []);

  // ---------- constellation node model ----------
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
    img.src = selfieUrl(n.id);
  };

  const recomputeLinks = () => {
    const nodes = nodesRef.current;
    if (nodes.length > 900) {
      linksRef.current = [];
      return;
    }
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
      n.name = d.name;
      n.vector = d.vector;
      n.teamId = d.teamId;
      if (n.hasSelfie !== d.hasSelfie) {
        n.hasSelfie = d.hasSelfie;
        loadImage(n);
      }
      if (gotSelfie) n.pulseUntil = performance.now() + 1400;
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
      teamId: d.teamId,
      hasSelfie: d.hasSelfie,
      img: null,
      x: fresh ? wall / 2 + (Math.random() - 0.5) * 160 : 30 + Math.random() * (wall - 60),
      y: fresh ? LED_TOP_BAR + (h - LED_TOP_BAR) / 2 + (Math.random() - 0.5) * 120 : LED_TOP_BAR + 30 + Math.random() * (h - LED_TOP_BAR - 60),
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

  // ---------- constellation draw loop ----------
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
      setSize({ w, h });
    };
    resize();
    window.addEventListener('resize', resize);

    const CELL = 46;
    const MIN_DIST = 46;
    const GOLDEN = Math.PI * (3 - Math.sqrt(5));

    const draw = (ts) => {
      raf = requestAnimationFrame(draw);
      if (modeRef.current === 'mosaic') {
        last = null;
        return;
      }
      const { w, h } = dims.current;
      const now = performance.now();
      const dt = Math.min(last ? (ts - last) / 1000 : 0.016, 0.05);
      last = ts;
      const nodes = nodesRef.current;
      const wall = rightWall();
      const top = LED_TOP_BAR + 18;
      const big = nodes.length > 300;
      const teamsList = teamsRef.current;
      const teamMode = modeRef.current === 'teams' && teamsList.length > 0;
      const settling = teamMode && now - teamModeAt.current > 1400;
      const rectOf = teamMode ? teamGrid(teamsList.length, w, h) : null;

      // --- motion ---
      if (settling) {
        for (const n of nodes) {
          const m = memberIdx.current.get(n.id);
          if (!m) continue;
          const rect = rectOf(m.ti);
          const headerH = 34;
          const cx = rect.x + rect.w / 2;
          const cy = rect.y + headerH + (rect.h - headerH - 10) / 2;
          const ry = ((rect.h - headerH - 10) / 2) * 0.82;
          const rx = (rect.w / 2) * 0.62;
          const t = (m.k + 0.5) / Math.max(1, m.n);
          const rr = Math.sqrt(t);
          const ang = m.k * GOLDEN;
          const tx = cx + Math.cos(ang) * rr * rx;
          const ty = cy + Math.sin(ang) * rr * ry;
          const ease = Math.min(1, 3.2 * dt);
          n.x += (tx - n.x) * ease + Math.sin(ts / 1400 + m.k) * 0.12;
          n.y += (ty - n.y) * ease + Math.cos(ts / 1600 + m.k) * 0.12;
        }
      } else {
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
          } else if (sp > 85 && !teamMode) {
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

      if (teamMode) {
        // team blocks
        teamsList.forEach((t, i) => {
          const rect = rectOf(i);
          ctx.save();
          roundRect(ctx, rect.x, rect.y, rect.w, rect.h, 14);
          ctx.fillStyle = 'rgba(255,255,255,0.025)';
          ctx.fill();
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = hexToRgba(t.hex, 0.55);
          ctx.shadowColor = t.hex;
          ctx.shadowBlur = settling ? 12 : 0;
          ctx.stroke();
          ctx.restore();
          ctx.font = '700 15px Poppins, system-ui, sans-serif';
          ctx.fillStyle = t.hex;
          ctx.textAlign = 'left';
          ctx.fillText(`TEAM ${t.number}`, rect.x + 12, rect.y + 23);
          ctx.font = '500 11px Inter, system-ui, sans-serif';
          ctx.fillStyle = 'rgba(245,240,232,.5)';
          ctx.textAlign = 'right';
          ctx.fillText(`${t.size || t.memberIds.length}${t.area ? `  ·  ${t.area}` : ''}`, rect.x + rect.w - 12, rect.y + 23);
        });
        // star lines from each member to the team centre
        if (settling) {
          ctx.lineWidth = 0.7;
          for (const n of nodes) {
            const m = memberIdx.current.get(n.id);
            if (!m) continue;
            const rect = rectOf(m.ti);
            ctx.strokeStyle = hexToRgba(m.hex, 0.22);
            ctx.beginPath();
            ctx.moveTo(n.x, n.y);
            ctx.lineTo(rect.x + rect.w / 2, rect.y + 34 + (rect.h - 44) / 2);
            ctx.stroke();
          }
        }
      } else {
        // persistent links (similar profiles)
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
      }

      // nodes
      const showAllLabels = !teamMode && nodes.length <= LABEL_LIMIT;
      ctx.font = "500 11.5px Inter, system-ui, sans-serif";
      ctx.textAlign = 'left';
      for (const n of nodes) {
        const age = now - n.bornAt;
        const entry = Math.min(1, age / 600);
        const pulsing = now < n.pulseUntil;
        const pulseAmt = pulsing ? 1 + 0.6 * ((n.pulseUntil - now) / 1400) : 1;
        const face = !!n.img;
        const m = teamMode ? memberIdx.current.get(n.id) : null;
        const teamHex = m?.hex;
        const smallTeams = teamMode && nodes.length > 200;
        const base = face ? (big || smallTeams ? 9 : 13) : big ? 5 : 6.5;
        const r = base * pulseAmt * entry;
        if (r <= 0.2) continue;
        if (age < 1600) {
          const t = age / 1600;
          ctx.beginPath();
          ctx.arc(n.x, n.y, base + t * 44, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(232,185,35,${0.75 * (1 - t)})`;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        const halo = r * 4.5;
        if (!teamMode) ctx.drawImage(face ? haloFace : haloDot, n.x - halo, n.y - halo, halo * 2, halo * 2);
        if (face) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
          ctx.clip();
          ctx.drawImage(n.img, n.x - r, n.y - r, r * 2, r * 2);
          ctx.restore();
          ctx.beginPath();
          ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
          ctx.strokeStyle = teamHex || (pulsing ? 'rgba(255,200,90,1)' : 'rgba(232,185,35,0.85)');
          ctx.lineWidth = teamHex ? 2.2 : pulsing ? 2.5 : 1.5;
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
          ctx.fillStyle = teamHex || '#e8571a';
          ctx.fill();
          ctx.beginPath();
          ctx.arc(n.x - r * 0.28, n.y - r * 0.28, r * 0.35, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255,255,255,0.55)';
          ctx.fill();
        }
        if (showAllLabels || (!teamMode && age < NEW_LABEL_MS)) {
          const fresh = age < NEW_LABEL_MS ? 1 - Math.max(0, age - NEW_LABEL_MS + 1500) / 1500 : 0;
          const alpha = showAllLabels ? 0.55 * entry : 0.8 * fresh;
          if (alpha > 0.02) {
            ctx.fillStyle = `rgba(245,240,232,${alpha})`;
            const lx = n.x + r + 6;
            ctx.fillText(ledTruncate(ctx, n.name, Math.max(40, wall - lx - 8)), lx, n.y + 4);
          }
        }
      }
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
        setGame(res.game);
        setConfig(res.config);
        setTeamsAll(res.teams || []);
        clearAll();
        (res.nodes || []).forEach((d) => upsertNode(d, false));
        recomputeLinks();
        tilesRef.current = new Map((res.tiles || []).map((t) => [t.id, t]));
        mosaicApi.current?.all();
      });
    };
    const onStats = (s) => setStats(s);
    const onGame = (g) => setGame(g);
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
    const onRemoved = ({ id }) => {
      removeNode(id);
      tilesRef.current.delete(id);
      mosaicApi.current?.all();
    };
    const onTeams = (list) => setTeamsAll(list);
    const onTiles = (batch) => {
      if (mosaicApi.current) mosaicApi.current.update(batch);
      else batch.forEach((t) => tilesRef.current.set(t.id, t));
    };
    const onTilesAll = (list) => {
      tilesRef.current = new Map(list.map((t) => [t.id, t]));
      mosaicApi.current?.all();
    };
    const onConfig = (c) => setConfig(c);
    const onEvent = (event) => {
      setConfig((c) => (c ? { ...c, event } : c));
      setGame((g) => (g ? { ...g, stage: event.stage, finalComplete: event.finalComplete, tour: event.tour } : g));
    };
    const onReset = () => {
      clearAll();
      setTeamsAll([]);
      tilesRef.current = new Map();
      mosaicApi.current?.all();
      setStats((s) => ({ ...s, joined: 0, selfies: 0 }));
    };
    const onDisconnect = () => setOnline(false);
    const handlers = {
      connect: hello,
      disconnect: onDisconnect,
      stats: onStats,
      game: onGame,
      joined: onJoined,
      node: onNode,
      nodes: onNodes,
      'node:removed': onRemoved,
      teams: onTeams,
      tiles: onTiles,
      'tiles:all': onTilesAll,
      config: onConfig,
      event: onEvent,
      reset: onReset,
    };
    Object.entries(handlers).forEach(([e, f]) => socket.on(e, f));
    if (socket.connected) hello();
    return () => Object.entries(handlers).forEach(([e, f]) => socket.off(e, f));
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
      const p = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
      if (p && p.catch) p.catch(() => {});
    } catch {
      /* not supported */
    }
  }

  const joinUrl = config?.joinUrl || `${window.location.origin}/`;
  const displayUrl = joinUrl.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const joinOpen = !!config?.event?.joinOpen;
  const qrW = qrPanelWidth(size.w);
  const showQr = qrOpen && mode === 'join';
  const short = size.h < 860;
  const qrSize = Math.max(140, Math.min(qrW - 84, size.h - LED_TOP_BAR - (short ? 250 : 380)));
  const taps = config?.profileQuestions?.length || 5;
  const compact = size.w < 1500;
  const g = game || {};
  const pct = Math.round((g.completion || 0) * 100);
  const STAGE_LABEL = {
    join: 'Join',
    formation: 'AI team formation',
    huddle: 'Huddle at your flag',
    level1: 'Level 1: Solo Unlock',
    roundA: 'Level 2: Cross Over, Round A',
    roundB: 'Level 2: Cross Over, Round B',
    final: g.finalComplete ? 'HOH is complete' : 'Final Unlock',
    manifesto: 'The HOH learning manifesto',
    launch: 'The fair is open',
  };
  const mosaicRegion =
    stage === 'manifesto' ? { top: LED_TOP_BAR, bottom: LED_TOP_BAR + (size.h - LED_TOP_BAR) * 0.56 } : { top: LED_TOP_BAR, bottom: size.h };
  const holdPct = g.connected ? g.holding / g.connected : 0;

  return (
    <div className="led-root">
      <canvas ref={canvasRef} className="led-canvas" style={{ visibility: mode === 'mosaic' ? 'hidden' : 'visible' }} />
      {mode === 'mosaic' && (
        <MosaicView tilesRef={tilesRef} apiRef={mosaicApi} game={g} teams={teams} config={config} region={mosaicRegion} />
      )}

      <header className="led-bar">
        <div className="led-bar-left">
          <img src="/logo.png" alt="Carnelian" className="led-bar-logo" />
          <div className="led-bar-titles">
            <span className="led-bar-title">{config?.eventName || 'MADE OF US'}</span>
            <span className="led-bar-sub">{mode === 'join' ? config?.eventSubtitle : STAGE_LABEL[stage]}</span>
          </div>
        </div>
        <div className="led-bar-center">
          {mode === 'join' && (
            <>
              <span className="led-num">{stats.joined}</span>
              <span className="led-num-label">joined</span>
              <span className="led-sep" />
              <span className="led-num gold">{stats.selfies}</span>
              <span className="led-num-label">faces</span>
            </>
          )}
          {mode === 'teams' && (
            <>
              <span className="led-num">{teams.length}</span>
              <span className="led-num-label">teams</span>
              <span className="led-sep" />
              <span className="led-num gold">{g.joined ?? stats.joined}</span>
              <span className="led-num-label">people</span>
            </>
          )}
          {mode === 'mosaic' && (
            <>
              <span className="led-num">{pct}%</span>
              <span className="led-num-label">complete</span>
              <span className="led-sep" />
              <span className="led-num gold">{g.connections || 0}</span>
              <span className="led-num-label">cross-team connections</span>
              <span className="led-sep" />
              <span className="led-num">{g.rescues || 0}</span>
              <span className="led-num-label">rescues</span>
            </>
          )}
        </div>
        <div className="led-bar-right">
          {!compact && <span className="led-tag">Convey Meaning. Create Significance.</span>}
          {mode === 'join' && (
            <button className={`led-pill ${qrOpen ? 'on' : ''}`} onClick={() => setQrOpen((o) => !o)}>
              <QrCode size={15} aria-hidden /> {qrOpen ? 'Hide QR' : 'QR code'}
            </button>
          )}
          <button className={`led-pill ${fullscreen ? 'on' : ''}`} onClick={toggleFullscreen} title="Full screen (F)">
            {fullscreen ? <Minimize size={15} aria-hidden /> : <Maximize size={15} aria-hidden />}
            {!compact && (fullscreen ? 'Exit full screen' : 'Full screen')}
          </button>
        </div>
      </header>

      {showQr && (
        <aside className={`led-qr-panel ${short ? 'short' : ''}`} style={{ width: qrW }}>
          <div className="led-qr-label">{joinOpen ? 'Scan to join' : 'Joining opens shortly'}</div>
          <div className={`led-qr-card ${joinOpen ? '' : 'dim'}`}>
            <QRCodeSVG value={joinUrl} size={qrSize} bgColor="#fdfaf5" fgColor="#14100c" level="M" />
          </div>
          <div className="led-qr-url">{displayUrl}</div>
          {!short && (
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
          )}
          <div className="led-bigcount">
            <span className="led-bigcount-num">{stats.joined}</span>
            <span className="led-bigcount-label">people are part of the picture</span>
          </div>
        </aside>
      )}

      {mode === 'join' && stats.joined === 0 && (
        <div className="led-empty" style={{ right: showQr ? qrW : 0 }}>
          <div className="led-empty-kicker">{config?.eventSubtitle}</div>
          <div className="led-empty-title">{joinOpen ? 'Scan the code to join' : 'Joining opens shortly'}</div>
          <div className="led-empty-sub">Every person who joins appears here.</div>
        </div>
      )}

      {formingBanner && mode === 'teams' && (
        <div className="led-banner">
          <div className="led-banner-kicker">AI is forming</div>
          <div className="led-banner-title">{teams.length} teams</div>
        </div>
      )}
      {stage === 'huddle' && (
        <div className="led-huddle">
          <MessagesSquare size={22} aria-hidden /> 60-second hello: your name, what you do, and one thing you want to learn this year
        </div>
      )}

      {stage === 'final' && !g.finalComplete && (
        <div className="led-hold">
          <div className="led-hold-title">
            <Fingerprint size={28} aria-hidden /> Press and hold on your phone to complete HOH
          </div>
          <div className="led-hold-track">
            <span style={{ width: `${Math.min(100, holdPct * 100)}%` }} />
            <i style={{ left: `${(g.holdTarget || 0.7) * 100}%` }} />
          </div>
          <div className="led-hold-nums">
            <strong>{g.holding || 0}</strong> of {g.connected || 0} holding
          </div>
        </div>
      )}

      {stage === 'manifesto' && g.manifesto && (
        <div className="led-manifesto" style={{ top: mosaicRegion.bottom }}>
          <div className="led-manifesto-kicker">The HOH learning manifesto</div>
          {(g.manifesto.lines || []).map((l, i) => (
            <p key={`${i}-${l}`} style={{ animationDelay: `${0.6 + i * 1.6}s` }}>
              {l}
            </p>
          ))}
          {g.manifesto.top?.length > 0 && (
            <div className="led-manifesto-top" style={{ animationDelay: `${0.6 + (g.manifesto.lines || []).length * 1.6}s` }}>
              {g.manifesto.top.map((w) => (
                <span key={w}>{w}</span>
              ))}
            </div>
          )}
        </div>
      )}

      {stage === 'launch' && (
        <div className="led-launch">
          <div className="led-launch-kicker">{config?.eventSubtitle}</div>
          <div className="led-launch-title">{config?.launchTitle}</div>
          <div className="led-launch-agenda">
            {(config?.launchAgenda || []).map((a, i) => (
              <div key={a} style={{ animationDelay: `${0.4 + i * 0.3}s` }}>
                <span>{i + 1}</span>
                {a}
              </div>
            ))}
          </div>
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

  async function setAbsent(p, absent) {
    await api(`/api/admin/participants/${p.id}/absent`, { method: 'POST', admin, body: { absent } });
    setList((l) => l.map((x) => (x.id === p.id ? { ...x, absent } : x)));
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
              <th>Team</th>
              <th>Progress</th>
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
                <td>
                  {p.teamNumber ? (
                    <span className="team-pill">
                      <i style={{ background: p.hex }} /> {p.teamNumber}
                    </span>
                  ) : (
                    '-'
                  )}
                </td>
                <td>
                  {p.events ?? 0}/6{p.stuck ? <span className="stuck-chip">stuck</span> : null}
                  {p.rescues ? <span className="ok-chip">{p.rescues} rescues</span> : null}
                </td>
                {cols.map((c) => (
                  <td key={c.key}>{p.profile?.[c.key]}</td>
                ))}
                <td>{p.photoChoice || 'pending'}</td>
                <td className="actions">
                  <button
                    className={`c-icon ${p.absent ? 'confirm' : ''}`}
                    title={p.absent ? 'Mark as back' : 'Mark as away (left early, no battery)'}
                    onClick={() => setAbsent(p, !p.absent)}
                  >
                    <UserRound size={16} /> {p.absent ? 'Away' : ''}
                  </button>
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
                <td colSpan={cols.length + 7} className="muted empty">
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
      flagAreasText: (s.flagAreas || []).join('\n'),
      launchAgendaText: (s.launchAgenda || []).join('\n'),
      fallbackText: (s.fallbackManifesto || []).join('\n'),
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
        ...Object.fromEntries(NUMBER_SETTINGS.map(([k]) => [k, Number(draft[k])])),
        manifestoPrompt: draft.manifestoPrompt,
        launchTitle: draft.launchTitle,
        flagAreas: String(draft.flagAreasText || '').split('\n'),
        launchAgenda: String(draft.launchAgendaText || '').split('\n'),
        fallbackManifesto: String(draft.fallbackText || '').split('\n'),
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

      <h3 className="section-title">Timers and thresholds</h3>
      <div className="card form-grid">
        {NUMBER_SETTINGS.map(([k, label]) => (
          <label key={k}>
            {label}
            <input className="c-input" type="number" value={draft[k] ?? ''} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} />
          </label>
        ))}
      </div>

      <h3 className="section-title">Flags, manifesto and launch</h3>
      <div className="card form-grid">
        <label>
          Flag areas (one per line, teams are spread across them in order)
          <textarea className="c-input" rows={4} value={draft.flagAreasText} onChange={(e) => setDraft({ ...draft, flagAreasText: e.target.value })} />
        </label>
        <label>
          Manifesto prompt on phones
          <input className="c-input" value={draft.manifestoPrompt || ''} onChange={(e) => setDraft({ ...draft, manifestoPrompt: e.target.value })} />
        </label>
        <label>
          Fallback manifesto (one line per row)
          <textarea className="c-input" rows={5} value={draft.fallbackText} onChange={(e) => setDraft({ ...draft, fallbackText: e.target.value })} />
        </label>
        <label>
          Launch screen title
          <input className="c-input" value={draft.launchTitle || ''} onChange={(e) => setDraft({ ...draft, launchTitle: e.target.value })} />
        </label>
        <label>
          Day one agenda on the launch screen (one per line)
          <textarea className="c-input" rows={4} value={draft.launchAgendaText} onChange={(e) => setDraft({ ...draft, launchAgendaText: e.target.value })} />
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
  const [tab, setTab] = useState('run');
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
    { id: 'run', label: 'Run', icon: Play },
    { id: 'live', label: 'Join', icon: Activity },
    { id: 'manifesto', label: 'Manifesto', icon: PenLine },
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
        ) : tab === 'run' ? (
          <RunTab admin={admin} state={state} onChanged={loadState} version={version} />
        ) : tab === 'live' ? (
          <LiveTab stats={stats} settings={state.settings} admin={admin} onEvent={loadState} />
        ) : tab === 'manifesto' ? (
          <ManifestoTab admin={admin} onChanged={loadState} />
        ) : tab === 'people' ? (
          <ParticipantsTab admin={admin} settings={state.settings} version={version} />
        ) : (
          <SettingsTab admin={admin} settings={state.settings} onSaved={loadState} />
        )}
      </main>
    </div>
  );
}

// ============================== console/RunTab.js ==============================
const NUMBER_SETTINGS = [
  ['puzzleHintSeconds', 'Puzzle hint after (seconds)'],
  ['rescueOfferSeconds', 'Offer rescue after (seconds)'],
  ['hintNameSeconds', 'Hint trail: first name after (s)'],
  ['hintFunctionSeconds', 'Hint trail: function and area after (s)'],
  ['hintPulseSeconds', 'Hint trail: target phone pulses after (s)'],
  ['staleDeliveryMinutes', 'Flag a delivery as stale after (minutes)'],
  ['connectionPromptSeconds', 'Connection prompt length (s)'],
  ['finalTriggerPercent', 'Suggest Final Unlock at completion (%)'],
  ['finalHoldPercent', 'Logo completes when this % are holding'],
  ['mosaicTiles', 'Mosaic tiles (more = sharper logo)'],
];

const STAGE_FLOW = [
  { id: 'join', label: 'Join', hint: 'Open join 20 minutes before the start.' },
  { id: 'formation', label: 'Run AI team formation', hint: 'Builds the teams. The LED shows the constellation splitting into teams.' },
  { id: 'huddle', label: 'Huddle at flags', hint: 'Phones show the 60-second hello prompt.' },
  { id: 'level1', label: 'Start Level 1', hint: 'Puzzles and key pass inside each team. The LED switches to the mosaic.' },
  { id: 'roundA', label: 'Start Round A', hint: 'Cross-team deliveries, round one.' },
  { id: 'roundB', label: 'Start Round B', hint: 'Cross-team deliveries, round two, to a different team.' },
  { id: 'final', label: 'Final Unlock', hint: 'Everyone presses and holds. The logo completes at the hold threshold.' },
  { id: 'manifesto', label: 'Show manifesto', hint: 'Generate and approve it in the Manifesto tab first.' },
  { id: 'launch', label: 'Launch the fair', hint: 'Launch screen with the day one agenda.' },
];

function fmtAge(s) {
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m ${s % 60}s`;
}

function RunTab({ admin, state, onChanged, version }) {
  const [dash, setDash] = useState(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [armed, setArmed] = useState(null);
  const [tourTeam, setTourTeam] = useState(1);

  const load = useCallback(async () => {
    try {
      setDash(await api('/api/admin/dashboard', { admin, retries: 0 }));
    } catch {
      /* keep */
    }
  }, [admin]);
  useEffect(() => {
    load();
    const id = setInterval(load, 2500);
    return () => clearInterval(id);
  }, [load]);
  useEffect(() => {
    load();
  }, [version, load]);

  const ev = state?.event || {};
  const s = dash?.summary || {};
  const stage = s.stage || ev.stage || 'join';
  const curIdx = STAGE_FLOW.findIndex((x) => x.id === stage);
  const settings = state?.settings || {};

  async function run(label, fn) {
    setBusy(label);
    setMsg('');
    try {
      const r = await fn();
      if (r?.message) setMsg(r.message);
      await load();
      onChanged();
    } catch (err) {
      setMsg(`Not done: ${err.body?.error || err.message}`);
    } finally {
      setBusy('');
      setArmed(null);
    }
  }

  const stageAction = (id) =>
    run(id, async () => {
      const r = await api('/api/admin/stage', { method: 'POST', admin, body: { stage: id } });
      if (id === 'formation') return { message: `Formed ${r.event ? r.result?.teams || '' : ''} teams.` };
      if (r.result?.matched !== undefined) return { message: `Matched ${r.result.matched} deliveries.` };
      return null;
    });

  const toggleJoin = () => run('join', () => api('/api/admin/event', { method: 'POST', admin, body: { joinOpen: !ev.joinOpen } }));
  const release = (round) =>
    run(`rel${round}`, async () => {
      const r = await api('/api/admin/release', { method: 'POST', admin, body: { round } });
      return { message: `Released ${r.released} people.` };
    });
  const missions = () =>
    run('missions', async () => {
      const r = await api('/api/admin/missions', { method: 'POST', admin, body: {} });
      return { message: r.made ? `Created ${r.made} bonus missions.` : 'No stale deliveries right now.' };
    });
  const tour = (mode, team) => run(`tour${mode}`, () => api('/api/admin/tour', { method: 'POST', admin, body: { mode, team } }));

  const completion = Math.round((s.completion || 0) * 100);
  const readyForFinal = stage === 'roundB' && completion >= (settings.finalTriggerPercent || 85);

  return (
    <div className="tab">
      <div className="card run-stages">
        {STAGE_FLOW.map((st, i) => {
          const done = i < curIdx;
          const current = i === curIdx;
          const next = i === curIdx + 1;
          const irreversible = ['formation', 'level1', 'roundA', 'roundB', 'final'].includes(st.id);
          return (
            <div key={st.id} className={`run-stage ${done ? 'done' : ''} ${current ? 'current' : ''} ${next ? 'next' : ''}`}>
              <span className="run-dot">{done ? <Check size={14} /> : i + 1}</span>
              <div className="run-text">
                <strong>{st.label}</strong>
                <span>{st.hint}</span>
              </div>
              {st.id === 'join' ? (
                <button className={`c-btn ${ev.joinOpen ? 'danger' : 'primary'}`} onClick={toggleJoin} disabled={!!busy}>
                  {ev.joinOpen ? <DoorClosed size={16} /> : <DoorOpen size={16} />} {ev.joinOpen ? 'Close join' : 'Open join'}
                </button>
              ) : (
                (next || current) && (
                  <button
                    className={`c-btn ${armed === st.id ? 'danger' : next ? 'primary' : ''}`}
                    disabled={!!busy || (current && irreversible)}
                    onClick={() => (irreversible && armed !== st.id ? setArmed(st.id) : stageAction(st.id))}
                  >
                    {busy === st.id ? <Loader2 className="spin" size={16} /> : <Play size={16} />}
                    {current ? 'Running' : armed === st.id ? 'Click again to start' : 'Start'}
                  </button>
                )
              )}
            </div>
          );
        })}
        {msg && <div className="c-msg run-msg">{msg}</div>}
      </div>

      {readyForFinal && (
        <div className="card run-ready">
          <Sparkles size={18} /> Completion is {completion}%. Ready for the Final Unlock.
        </div>
      )}

      <div className="stats-row six">
        <Stat label="Joined" value={s.joined ?? 0} icon={Users} />
        <Stat label="Complete" value={`${completion}%`} icon={Activity} />
        <Stat label="Cross-team" value={s.connections ?? 0} icon={Shuffle} />
        <Stat label="Rescues" value={s.rescues ?? 0} icon={HeartHandshake} />
        <Stat label="Stuck now" value={s.stuck ?? 0} icon={LifeBuoy} />
        <Stat label="Online" value={s.connected ?? 0} icon={Wifi} />
      </div>

      {stage === 'final' && (
        <div className="card run-final">
          <div>
            <strong>Hold meter</strong> {s.holding || 0} of {s.connected || 0} holding, target {Math.round((s.holdTarget || 0.7) * 100)}%
            {s.finalComplete && <span className="ok-chip">Complete</span>}
          </div>
          <div className="bd-bar big">
            <span style={{ width: `${s.connected ? (s.holding / s.connected) * 100 : 0}%` }} />
          </div>
          {s.finalComplete && (
            <div className="links-row">
              <span className="muted">Zoom tour:</span>
              <button className="c-btn" onClick={() => tour('auto')}>
                <Play size={14} /> Auto tour
              </button>
              <button className="c-btn" onClick={() => tour('overview')}>
                <Maximize size={14} /> Whole logo
              </button>
              <button className="c-btn" onClick={() => tour('pause')}>
                <Pause size={14} /> Pause
              </button>
              <select className="c-input slim" value={tourTeam} onChange={(e) => setTourTeam(Number(e.target.value))}>
                {(dash?.teams || []).map((t) => (
                  <option key={t.id} value={t.number}>
                    Team {t.number}
                  </option>
                ))}
              </select>
              <button className="c-btn" onClick={() => tour('team', tourTeam)}>
                <Users size={14} /> Show team
              </button>
            </div>
          )}
        </div>
      )}

      <div className="run-grid">
        <div className="card run-card">
          <h4>Interventions</h4>
          <div className="run-pending">
            <span>
              Keys pending <strong>{dash?.pending.keys ?? 0}</strong>
            </span>
            <span>
              Round A pending <strong>{dash?.pending.A ?? 0}</strong>
            </span>
            <span>
              Round B pending <strong>{dash?.pending.B ?? 0}</strong>
            </span>
          </div>
          <div className="links-row">
            <button className="c-btn" onClick={() => release('L1')} disabled={!!busy || curIdx < 3}>
              <Unlock size={14} /> Release Level 1 keys
            </button>
            <button className="c-btn" onClick={() => release('A')} disabled={!!busy || curIdx < 4}>
              <Unlock size={14} /> Release Round A
            </button>
            <button className="c-btn" onClick={() => release('B')} disabled={!!busy || curIdx < 5}>
              <Unlock size={14} /> Release Round B
            </button>
          </div>
          <div className="links-row">
            <button className="c-btn primary" onClick={missions} disabled={!!busy || curIdx < 4}>
              <Gift size={14} /> Turn stale deliveries into bonus missions ({dash?.stale.length || 0})
            </button>
            <span className="muted">Open missions: {s.missionsOpen || 0}</span>
          </div>
          {dash?.stale?.length > 0 && (
            <div className="run-list">
              {dash.stale.slice(0, 8).map((x, i) => (
                <div key={i}>
                  Round {x.round}: {x.from} (T{x.fromTeam}) to {x.to} (T{x.toTeam}), waiting {fmtAge(x.age)}
                </div>
              ))}
            </div>
          )}
          {dash?.pendingOver3min?.length > 0 && (
            <>
              <h5>Deliveries pending over 3 minutes ({dash.pendingOver3min.length})</h5>
              <div className="run-list">
                {dash.pendingOver3min.slice(0, 8).map((x, i) => (
                  <div key={i}>
                    Round {x.round}: {x.from} to {x.to}, {fmtAge(x.age)}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        <div className="card run-card">
          <h4>Stuck right now ({dash?.stuck.length || 0})</h4>
          <div className="run-list">
            {(dash?.stuck || []).slice(0, 14).map((x) => (
              <div key={x.id}>
                {x.name}, Team {x.team}, {x.context === 'l1' ? 'Level 1' : x.context === 'waiting' ? 'waiting' : `Round ${x.context}`}, {fmtAge(x.since)}
              </div>
            ))}
            {!dash?.stuck?.length && <div className="muted">Nobody</div>}
          </div>
        </div>
      </div>

      {dash?.teams?.length > 0 && (
        <>
          <h3 className="section-title">Teams</h3>
          <div className="team-grid">
            {dash.teams.map((t) => (
              <div key={t.id} className="card team-card" style={{ '--team': t.hex }}>
                <div className="team-head">
                  <span className="team-dot" />
                  <strong>Team {t.number}</strong>
                  <span className="muted">{t.colour}</span>
                  <span className="team-size">{t.size}</span>
                </div>
                <div className="bd-bar">
                  <span style={{ width: `${Math.round(t.progress * 100)}%`, background: t.hex }} />
                </div>
                <div className="team-meta">
                  {Math.round(t.progress * 100)}% · {t.women} women · {t.area || 'no area'}
                  {t.stuck > 0 && <span className="stuck-chip">{t.stuck} stuck</span>}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// ============================== console/ManifestoTab.js ==============================
function ManifestoTab({ admin, onChanged }) {
  const [dash, setDash] = useState(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    try {
      const d = await api('/api/admin/dashboard', { admin, retries: 0 });
      setDash(d);
      return d;
    } catch {
      return null;
    }
  }, [admin]);
  useEffect(() => {
    load().then((d) => {
      if (d?.manifesto?.lines) setDraft(d.manifesto.lines.join('\n'));
    });
    const id = setInterval(load, 5000);
    return () => clearInterval(id);
  }, [load]);

  const m = dash?.manifesto;

  async function act(label, fn) {
    setBusy(label);
    setMsg('');
    try {
      const r = await fn();
      if (r?.manifesto?.lines) setDraft(r.manifesto.lines.join('\n'));
      await load();
      onChanged();
    } catch (err) {
      setMsg(`Not done: ${err.body?.error || err.message}`);
    } finally {
      setBusy('');
    }
  }

  const generate = () => act('gen', () => api('/api/admin/manifesto/generate', { method: 'POST', admin, body: {} }));
  const approve = (approveIt) =>
    act('approve', () => api('/api/admin/manifesto', { method: 'POST', admin, body: { lines: draft.split('\n'), approve: approveIt } }));
  const fallback = () => act('fb', () => api('/api/admin/manifesto', { method: 'POST', admin, body: { useFallback: true, approve: false } }));
  const showIt = () => act('show', () => api('/api/admin/stage', { method: 'POST', admin, body: { stage: 'manifesto' } }));
  const hideEntry = (id, hidden) => act(`h${id}`, () => api(`/api/admin/manifesto/entries/${id}/hidden`, { method: 'POST', admin, body: { hidden } }));

  return (
    <div className="tab">
      <div className="card manifesto-card">
        <div className="links-row">
          <button className="c-btn primary" onClick={generate} disabled={!!busy}>
            {busy === 'gen' ? <Loader2 className="spin" size={16} /> : <Sparkles size={16} />} Generate from {dash?.manifestoEntries?.length || 0} lines
          </button>
          <button className="c-btn" onClick={fallback} disabled={!!busy}>
            <FileText size={16} /> Use fallback manifesto
          </button>
          {m && (
            <span className="muted">
              Source: {m.source}
              {m.top?.length ? `, top ideas: ${m.top.join(', ')}` : ''}
            </span>
          )}
        </div>
        <label className="m-label">Manifesto (one line per row, edit freely)</label>
        <textarea className="c-input" rows={7} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Generate first, or type your own" />
        <div className="links-row">
          <button className="c-btn" onClick={() => approve(false)} disabled={!!busy || !draft.trim()}>
            <Save size={16} /> Save draft
          </button>
          <button className="c-btn primary" onClick={() => approve(true)} disabled={!!busy || !draft.trim()}>
            <CheckCircle2 size={16} /> Approve
          </button>
          <button className="c-btn primary" onClick={showIt} disabled={!!busy || !m?.approved}>
            <Monitor size={16} /> Show on LED and phones
          </button>
          {m?.approved && <span className="ok-chip">Approved</span>}
        </div>
        {msg && <div className="c-msg">{msg}</div>}
      </div>

      <h3 className="section-title">Lines from participants ({dash?.manifestoEntries?.length || 0})</h3>
      <div className="card entries">
        {(dash?.manifestoEntries || []).map((e) => (
          <div key={e.id} className={`entry ${e.hidden ? 'row-hidden' : ''}`}>
            <span className="entry-text">{e.text}</span>
            <span className="muted">{e.name}</span>
            <button className="c-icon" title={e.hidden ? 'Include' : 'Exclude'} onClick={() => hideEntry(e.id, !e.hidden)}>
              {e.hidden ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          </div>
        ))}
        {!dash?.manifestoEntries?.length && <div className="muted empty">No lines yet. People submit once they are fully connected.</div>}
      </div>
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

/* ============================== GAME (phone) ============================== */

.g-bar-title {
  flex: 1;
  font-family: var(--display);
  font-weight: 700;
  font-size: 15px;
  color: var(--ink-2);
}
.g-dots {
  display: flex;
  gap: 6px;
}
.g-dots span {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--track);
  border: 1.5px solid var(--line);
}
.g-dots span.on {
  background: var(--gold);
  border-color: var(--gold);
  box-shadow: 0 0 10px rgba(232, 185, 35, 0.6);
}
.g-progress {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  font-size: 15px;
  color: var(--ink-2);
  font-weight: 600;
}
.g-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(232, 185, 35, 0.15);
  color: var(--gold);
  font-size: 13px;
}
.g-team-line {
  font-family: var(--display);
  font-weight: 700;
  font-size: 18px;
  line-height: 1.35;
}
.g-flag-where {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 700;
  color: var(--carnelian-bright);
}

.g-task {
  width: 100%;
  text-align: left;
  border-radius: 18px;
  border: 1.5px solid var(--line);
  background: var(--surface);
  color: var(--ink);
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  font-family: inherit;
  font-size: 17px;
  cursor: pointer;
}
div.g-task {
  cursor: default;
}
.g-task.go {
  border-color: rgba(232, 87, 26, 0.6);
  box-shadow: 0 8px 26px rgba(193, 68, 14, 0.18);
}
.g-task.wait {
  border-style: dashed;
}
.g-task.amber {
  border-color: var(--amber);
  background: rgba(255, 179, 0, 0.12);
}
.g-task.done {
  border-color: rgba(61, 220, 132, 0.5);
}
.g-task.quiet {
  opacity: 0.85;
}
.g-task-row {
  display: flex;
  align-items: center;
  gap: 14px;
}
.g-task-icon {
  width: 44px;
  height: 44px;
  border-radius: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(193, 68, 14, 0.15);
  color: var(--carnelian-bright);
  flex: none;
}
.g-task.wait .g-task-icon {
  background: rgba(232, 185, 35, 0.12);
  color: var(--gold);
}
.g-task.done .g-task-icon {
  background: rgba(61, 220, 132, 0.12);
  color: #3ddc84;
}
.g-task-text {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.g-task-text strong {
  font-size: 18px;
}
.g-task-text span {
  font-size: 15px;
  color: var(--ink-2);
}
.g-task-chev {
  color: var(--ink-2);
}
.g-inline {
  display: flex;
  gap: 10px;
}
.g-inline .text-input {
  flex: 1;
  min-width: 0;
  letter-spacing: 0.08em;
}
.g-inline .btn {
  width: auto;
  flex: none;
}
.code-input {
  font-size: 26px !important;
  text-align: center;
  letter-spacing: 0.3em !important;
}

.g-target {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 12px;
  border-radius: 16px;
  border: 2px solid var(--team);
  background: var(--surface-flat);
}
.g-target-tile {
  width: 64px;
  height: 64px;
  border-radius: 14px;
  background: var(--team);
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  flex: none;
}
.g-target-tile svg {
  width: 60%;
  height: 60%;
}
.g-target-team {
  font-family: var(--display);
  font-weight: 800;
  font-size: 22px;
}
.g-target-desc {
  color: var(--ink-2);
  font-weight: 600;
}

.g-timer {
  position: relative;
  height: 8px;
  border-radius: 8px;
  background: var(--track);
  overflow: visible;
}
.g-timer span {
  display: block;
  height: 100%;
  border-radius: 8px;
  background: linear-gradient(90deg, var(--carnelian-bright), var(--gold));
  transition: width 1s linear;
}
.g-timer i {
  position: absolute;
  top: -4px;
  width: 2px;
  height: 16px;
  background: var(--gold);
}

.pz {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.pz-help {
  margin: 0;
  color: var(--ink-2);
  font-size: 16px;
}
.pz-hint {
  font-weight: 700;
  color: var(--gold);
  font-size: 15px;
}
.slide-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 4px;
  width: min(86vw, 340px);
  aspect-ratio: 1;
  align-self: center;
  padding: 4px;
  border-radius: 16px;
  background: var(--surface-flat);
  border: 1.5px solid var(--line);
}
.slide-tile {
  border: 0;
  border-radius: 10px;
  background-size: 300% 300%;
  position: relative;
  cursor: pointer;
  transition: transform 0.1s;
}
.slide-tile span {
  position: absolute;
  top: 4px;
  left: 6px;
  font-size: 12px;
  font-weight: 800;
  color: rgba(255, 255, 255, 0.9);
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.5);
}
.slide-tile.flash {
  animation: flash 0.8s ease-in-out infinite;
}
@keyframes flash {
  50% {
    box-shadow: 0 0 0 4px var(--gold), 0 0 26px var(--gold);
  }
}
.slide-gap {
  border-radius: 10px;
  border: 2px dashed var(--line);
}
.seq-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.seq-card {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 56px;
  padding: 10px 14px;
  border-radius: 14px;
  border: 1.5px solid var(--line);
  background: var(--surface-flat);
  color: var(--ink);
  font-size: 17px;
  font-weight: 600;
  text-align: left;
  cursor: pointer;
}
.seq-card.sel {
  border-color: var(--gold);
  box-shadow: 0 0 0 3px rgba(232, 185, 35, 0.3);
}
.seq-card.locked {
  border-color: rgba(61, 220, 132, 0.6);
}
.seq-card svg {
  margin-left: auto;
  color: #3ddc84;
}
.seq-n {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--grad);
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  flex: none;
}
.pair-cols {
  display: grid;
  grid-template-columns: 1fr 1.25fr;
  gap: 10px;
}
.pair-col {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.pair-chip {
  min-height: 60px;
  padding: 8px 10px;
  border-radius: 12px;
  border: 1.5px solid var(--line);
  background: var(--surface-flat);
  color: var(--ink);
  font-size: 15px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  cursor: pointer;
  text-align: left;
}
.pair-chip.meaning {
  font-weight: 500;
  font-size: 14px;
}
.pair-chip.sel {
  border-color: var(--gold);
  box-shadow: 0 0 0 3px rgba(232, 185, 35, 0.3);
}
.pair-chip.done {
  border-color: var(--pc);
  background: color-mix(in srgb, var(--pc) 22%, transparent);
}
.weave-clue {
  font-family: var(--display);
  font-weight: 700;
  font-size: 20px;
  line-height: 1.3;
}
.weave-slots,
.weave-letters {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  justify-content: center;
}
.weave-slot,
.weave-letter {
  width: 46px;
  height: 54px;
  border-radius: 10px;
  font-family: var(--display);
  font-size: 24px;
  font-weight: 800;
  cursor: pointer;
}
.weave-slot {
  border: 2px solid var(--line);
  background: transparent;
  color: var(--ink);
}
.weave-slot.locked {
  border-color: #3ddc84;
  color: #3ddc84;
}
.weave-letter {
  border: 0;
  background: var(--grad);
  color: #fff;
}
.weave-letter.used {
  opacity: 0.2;
}

.g-key {
  border-radius: 20px;
  padding: 22px;
  text-align: center;
  background: var(--grad);
  color: #fff;
  box-shadow: 0 10px 30px rgba(193, 68, 14, 0.35);
}
.g-key span {
  display: block;
  font-size: 13px;
  letter-spacing: 0.2em;
  text-transform: uppercase;
  opacity: 0.85;
}
.g-key strong {
  font-family: var(--display);
  font-size: 44px;
  letter-spacing: 0.06em;
}
.g-done {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 10px;
  margin: 30px 0 10px;
}
.g-done.small {
  margin: 10px 0 0;
}
.g-done svg {
  color: #3ddc84;
}
.gold {
  color: var(--gold);
}
.g-chip {
  align-self: flex-start;
  padding: 5px 12px;
  border-radius: 999px;
  background: rgba(193, 68, 14, 0.15);
  color: var(--carnelian-bright);
  font-size: 13px;
  font-weight: 700;
}
.g-question {
  margin: 0;
  font-family: var(--display);
  font-size: 22px;
  line-height: 1.3;
}
.option.wrong {
  border-color: #ff6b6b;
  animation: shake 0.35s;
}
@keyframes shake {
  25% {
    transform: translateX(-6px);
  }
  75% {
    transform: translateX(6px);
  }
}

.trail {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.trail-step {
  display: flex;
  gap: 12px;
  padding: 12px;
  border-radius: 14px;
  border: 1.5px dashed var(--line);
  opacity: 0.55;
}
.trail-step.on {
  opacity: 1;
  border-style: solid;
  background: var(--surface-flat);
}
.trail-step > div {
  display: flex;
  flex-direction: column;
  gap: 6px;
  flex: 1;
}
.trail-step strong {
  font-size: 15px;
  color: var(--ink-2);
}
.trail-step span {
  font-size: 18px;
  font-weight: 700;
}
.trail-n {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--track);
  display: flex !important;
  align-items: center;
  justify-content: center;
  font-size: 14px !important;
  flex: none;
}
.trail-step.on .trail-n {
  background: var(--grad);
  color: #fff;
}

.scan-box {
  position: relative;
  width: 100%;
  aspect-ratio: 1;
  border-radius: 20px;
  overflow: hidden;
  background: #000;
}
.scan-box video {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.scan-frame {
  position: absolute;
  inset: 16%;
  border: 3px solid rgba(232, 185, 35, 0.9);
  border-radius: 18px;
  box-shadow: 0 0 0 999px rgba(0, 0, 0, 0.35);
}
.scan-off,
.scan-busy {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
}
.scan-busy {
  background: rgba(0, 0, 0, 0.45);
}

.amber {
  position: fixed;
  inset: 0;
  z-index: 50;
  background: #ffb300;
  color: #1a1000;
  display: flex;
  align-items: center;
  justify-content: center;
  animation: amberPulse 1.8s ease-in-out infinite;
  overflow-y: auto;
}
@keyframes amberPulse {
  50% {
    background: #ffc93c;
  }
}
.amber-inner {
  max-width: 420px;
  width: 100%;
  padding: 24px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 12px;
}
.amber-inner h1 {
  margin: 0;
  font-family: var(--display);
  font-size: 30px;
}
.amber-inner p {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
}
.amber-qr {
  background: #fff;
  padding: 14px;
  border-radius: 18px;
  width: min(70vw, 280px);
}
.amber-qr svg {
  width: 100%;
  height: auto;
  display: block;
}
.amber-code {
  font-family: var(--display);
  font-size: 40px;
  font-weight: 800;
  letter-spacing: 0.25em;
}
.amber-small {
  font-size: 15px !important;
  opacity: 0.75;
}
.amber-btn {
  background: #1a1000;
  color: #ffb300;
}

.g-overlay {
  position: fixed;
  inset: 0;
  z-index: 40;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: var(--bg);
}
.g-connect {
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  max-width: 420px;
}
.g-connect svg {
  color: var(--gold);
}
.g-connect h1 {
  margin: 0;
  font-family: var(--display);
}
.g-connect-with {
  font-weight: 700;
  color: var(--carnelian-bright);
  letter-spacing: 0.05em;
  text-transform: uppercase;
  font-size: 14px;
}
.g-connect-q {
  font-family: var(--display);
  font-size: 26px;
  line-height: 1.3;
  font-weight: 700;
  margin: 0;
}
.g-connect-timer {
  font-family: var(--display);
  font-size: 40px;
  font-weight: 800;
  color: var(--gold);
}
.g-sought {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px;
  border-radius: 14px;
  background: var(--gold);
  color: #1a1410;
  font-weight: 800;
  animation: amberPulse 1s ease-in-out infinite;
}
.g-stat-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}
.g-stat {
  padding: 16px;
  border-radius: 16px;
  border: 1.5px solid var(--line);
  background: var(--surface-flat);
  display: flex;
  flex-direction: column;
}
.g-stat strong {
  font-family: var(--display);
  font-size: 34px;
}
.g-stat span {
  color: var(--ink-2);
  font-size: 14px;
}
.g-stat.amber-tint {
  border-color: var(--amber);
}
.g-section {
  font-size: 13px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--ink-2);
  font-weight: 700;
  margin-top: 6px;
}
.g-flag {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  border-radius: 12px;
  border: 1.5px solid var(--team);
  background: var(--surface-flat);
}
.g-flag-dot {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--team);
}
.g-flag em {
  margin-left: auto;
  font-style: normal;
  font-weight: 800;
  color: var(--amber);
}
.g-manifesto {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.g-manifesto label {
  font-family: var(--display);
  font-weight: 700;
}
.g-words {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  color: var(--ink-2);
  font-size: 14px;
}
.g-words .over {
  color: #ff6b6b;
  font-weight: 700;
}
.g-words .btn {
  width: auto;
  min-height: 48px;
}
.hold-screen {
  gap: 20px;
}
.hold-btn {
  width: min(78vw, 320px);
  aspect-ratio: 1;
  border-radius: 50%;
  border: 0;
  background: var(--grad);
  color: #fff;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  font-family: var(--display);
  font-size: 19px;
  font-weight: 800;
  padding: 30px;
  box-shadow: 0 14px 40px rgba(193, 68, 14, 0.45);
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  transition: transform 0.15s, box-shadow 0.15s;
}
.hold-btn.on {
  transform: scale(0.94);
  box-shadow: 0 0 0 14px rgba(232, 185, 35, 0.35), 0 0 70px rgba(232, 185, 35, 0.7);
  animation: holdPulse 1.2s ease-in-out infinite;
}
@keyframes holdPulse {
  50% {
    box-shadow: 0 0 0 22px rgba(232, 185, 35, 0.2), 0 0 90px rgba(232, 185, 35, 0.8);
  }
}
.g-manifesto-lines p {
  font-family: var(--display);
  font-size: 22px;
  line-height: 1.35;
  font-weight: 700;
  margin: 0 0 12px;
  animation: rise 0.6s ease-out both;
}
.g-launch {
  font-family: var(--display);
  color: var(--carnelian-bright);
  font-weight: 800;
  font-size: 20px;
}
.qr-card.compact .qr {
  width: min(44vw, 180px) !important;
}

/* ============================== LED additions ============================== */
.led-qr-panel.short {
  gap: 12px;
  padding: 16px;
}
.led-qr-panel.short .led-bigcount-num {
  font-size: 44px;
}
.led-banner {
  position: absolute;
  inset: 0;
  z-index: 12;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  background: radial-gradient(circle, rgba(7, 8, 11, 0.72) 0%, transparent 65%);
  animation: rise 0.5s ease-out both;
}
.led-banner-kicker {
  font-size: 14px;
  letter-spacing: 0.3em;
  text-transform: uppercase;
  color: rgba(232, 185, 35, 0.85);
  font-weight: 700;
  margin-bottom: 12px;
}
.led-banner-title {
  font-family: var(--display);
  font-weight: 800;
  font-size: clamp(48px, 7vw, 110px);
  text-shadow: 0 0 60px rgba(232, 87, 26, 0.6);
}
.led-huddle {
  position: absolute;
  bottom: 18px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 12;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 22px;
  border-radius: 999px;
  background: rgba(13, 14, 18, 0.9);
  border: 1px solid rgba(232, 87, 26, 0.5);
  font-weight: 600;
  font-size: 17px;
  white-space: nowrap;
}
.led-hold {
  position: absolute;
  left: 50%;
  bottom: 4vh;
  transform: translateX(-50%);
  width: min(80vw, 1100px);
  z-index: 12;
  padding: 20px 28px;
  border-radius: 22px;
  background: rgba(13, 14, 18, 0.92);
  border: 1px solid rgba(232, 185, 35, 0.4);
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.led-hold-title {
  display: flex;
  align-items: center;
  gap: 12px;
  font-family: var(--display);
  font-weight: 800;
  font-size: clamp(18px, 2vw, 30px);
}
.led-hold-track {
  position: relative;
  height: 22px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  overflow: visible;
}
.led-hold-track span {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--carnelian-bright), var(--gold));
  box-shadow: 0 0 30px rgba(232, 185, 35, 0.6);
  transition: width 0.4s ease-out;
}
.led-hold-track i {
  position: absolute;
  top: -6px;
  width: 3px;
  height: 34px;
  background: #fff;
  border-radius: 2px;
}
.led-hold-nums {
  font-size: 16px;
  color: rgba(245, 240, 232, 0.7);
}
.led-hold-nums strong {
  font-family: var(--display);
  font-size: 22px;
  color: var(--gold);
}
.led-manifesto {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 12;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  padding: 1vh 6vw 3vh;
  text-align: center;
}
.led-manifesto-kicker {
  font-size: 14px;
  letter-spacing: 0.3em;
  text-transform: uppercase;
  color: rgba(232, 185, 35, 0.85);
  font-weight: 700;
  margin-bottom: 1.2vh;
}
.led-manifesto p {
  margin: 0 0 0.9vh;
  font-family: var(--display);
  font-weight: 700;
  font-size: clamp(18px, 2.2vw, 40px);
  line-height: 1.25;
  opacity: 0;
  animation: rise 0.9s ease-out forwards;
}
.led-manifesto-top {
  display: flex;
  gap: 12px;
  margin-top: 1vh;
  opacity: 0;
  animation: rise 0.9s ease-out forwards;
}
.led-manifesto-top span {
  padding: 6px 16px;
  border-radius: 999px;
  border: 1px solid rgba(232, 87, 26, 0.6);
  background: rgba(193, 68, 14, 0.15);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.1em;
  font-size: 14px;
}
.led-launch {
  position: absolute;
  inset: 64px 0 0;
  z-index: 12;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  background: radial-gradient(ellipse, rgba(7, 8, 11, 0.82) 0%, rgba(7, 8, 11, 0.55) 70%);
  animation: rise 0.8s ease-out both;
}
.led-launch-kicker {
  font-size: 15px;
  letter-spacing: 0.3em;
  text-transform: uppercase;
  color: var(--gold);
  font-weight: 700;
}
.led-launch-title {
  font-family: var(--display);
  font-weight: 800;
  font-size: clamp(36px, 5vw, 92px);
  margin: 2vh 0 4vh;
  max-width: 80vw;
  line-height: 1.1;
  text-shadow: 0 0 60px rgba(232, 87, 26, 0.5);
}
.led-launch-agenda {
  display: flex;
  flex-direction: column;
  gap: 1.4vh;
}
.led-launch-agenda div {
  display: flex;
  align-items: center;
  gap: 16px;
  font-size: clamp(18px, 1.8vw, 30px);
  font-weight: 600;
  opacity: 0;
  animation: rise 0.7s ease-out forwards;
}
.led-launch-agenda span {
  width: 42px;
  height: 42px;
  border-radius: 50%;
  background: var(--grad);
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: var(--display);
  font-weight: 800;
}

/* ============================== CONSOLE additions ============================== */
.stats-row.six {
  grid-template-columns: repeat(6, 1fr);
}
.run-stages {
  padding: 8px 18px;
}
.run-stage {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 10px 0;
  border-bottom: 1px solid rgba(255, 255, 255, 0.05);
  opacity: 0.55;
}
.run-stage:last-of-type {
  border-bottom: 0;
}
.run-stage.done {
  opacity: 0.45;
}
.run-stage.current,
.run-stage.next,
.run-stage:first-child {
  opacity: 1;
}
.run-stage.current .run-dot {
  background: var(--grad);
  color: #fff;
  box-shadow: 0 0 14px rgba(232, 87, 26, 0.6);
}
.run-dot {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.07);
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 700;
  font-size: 13px;
  flex: none;
}
.run-text {
  flex: 1;
  display: flex;
  flex-direction: column;
}
.run-text span {
  font-size: 13px;
  color: rgba(245, 240, 232, 0.5);
}
.run-msg {
  padding: 8px 0;
}
.run-ready {
  padding: 14px 18px;
  display: flex;
  align-items: center;
  gap: 10px;
  border-color: rgba(232, 185, 35, 0.5);
  color: var(--gold);
  font-weight: 700;
}
.run-final {
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.bd-bar.big {
  height: 14px;
}
.ok-chip,
.stuck-chip {
  display: inline-block;
  margin-left: 8px;
  padding: 2px 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 700;
}
.ok-chip {
  background: rgba(61, 220, 132, 0.15);
  color: #3ddc84;
}
.stuck-chip {
  background: rgba(255, 179, 0, 0.15);
  color: #ffb300;
}
.run-grid {
  display: grid;
  grid-template-columns: 1.4fr 1fr;
  gap: 12px;
}
.run-card {
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.run-card h4,
.run-card h5 {
  margin: 0;
}
.run-card h5 {
  color: rgba(245, 240, 232, 0.6);
}
.run-pending {
  display: flex;
  gap: 18px;
  flex-wrap: wrap;
  color: rgba(245, 240, 232, 0.65);
}
.run-pending strong {
  color: var(--cream);
}
.run-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 13px;
  color: rgba(245, 240, 232, 0.75);
  max-height: 240px;
  overflow: auto;
}
.c-input.slim {
  width: auto;
  padding: 7px 10px;
}
.team-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 10px;
}
.team-card {
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  border-color: color-mix(in srgb, var(--team) 45%, transparent);
}
.team-head {
  display: flex;
  align-items: center;
  gap: 8px;
}
.team-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--team);
  box-shadow: 0 0 10px var(--team);
}
.team-size {
  margin-left: auto;
  font-weight: 700;
}
.team-meta {
  font-size: 12px;
  color: rgba(245, 240, 232, 0.55);
}
.manifesto-card {
  padding: 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.m-label {
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: rgba(245, 240, 232, 0.5);
  font-weight: 600;
}
.entries {
  padding: 6px 14px;
  max-height: 520px;
  overflow: auto;
}
.entry {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 0;
  border-bottom: 1px solid rgba(255, 255, 255, 0.05);
}
.entry-text {
  flex: 1;
}
.c-table .team-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.c-table .team-pill i {
  width: 8px;
  height: 8px;
  border-radius: 50%;
}
@media (max-width: 1100px) {
  .stats-row.six {
    grid-template-columns: repeat(3, 1fr);
  }
  .run-grid {
    grid-template-columns: 1fr;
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