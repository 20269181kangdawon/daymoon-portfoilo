const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

const app = express();
const PORT = Number(process.env.PORT || 5000);
const HOST = process.env.HOST || '0.0.0.0';
const BODY_LIMIT = process.env.BODY_LIMIT || '25mb';
const STATIC_ROUTES = [
  path.join(__dirname, 'dist'),
  path.join(__dirname, '..', 'frontend', 'dist'),
];
const STATIC_ROOT = STATIC_ROUTES.find((candidate) => fs.existsSync(candidate));
const DATA_DIR = path.join(__dirname, 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const DEFAULT_PROFILE_TEXT = '안녕하세요. 저는 웹소설과 웹툰을 집필하는 작가입니다. 다양한 장르의 이야기를 통해 독자 여러분과 소통하고자 합니다.';

const DEFAULT_STATE = {
  profile: {
    text: DEFAULT_PROFILE_TEXT,
    image: null,
  },
  synopsis: [],
  characters: [],
  manuscripts: [],
};

function cloneDefaultState() {
  return JSON.parse(JSON.stringify(DEFAULT_STATE));
}

function ensureDataDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function readState() {
  try {
    if (!fs.existsSync(STATE_FILE)) {
      return cloneDefaultState();
    }

    const raw = fs.readFileSync(STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      ...cloneDefaultState(),
      ...parsed,
      profile: {
        ...cloneDefaultState().profile,
        ...(parsed.profile || {}),
      },
    };
  } catch (error) {
    console.warn('Failed to read state file, falling back to defaults.', error);
    return cloneDefaultState();
  }
}

function writeState(nextState) {
  ensureDataDir();
  fs.writeFileSync(STATE_FILE, JSON.stringify(nextState, null, 2), 'utf8');
}

function readStorageValue(key) {
  const state = readState();
  return state[key];
}

function writeStorageValue(key, value) {
  const state = readState();
  state[key] = value;
  writeState(state);
  return value;
}

function normalizeAllowedOrigin(value) {
  if (!value) return null;
  try {
    return new URL(value).origin;
  } catch {
    return value;
  }
}

const allowedOrigins = [
  normalizeAllowedOrigin(process.env.CORS_ORIGIN),
  normalizeAllowedOrigin(process.env.RENDER_EXTERNAL_URL),
].filter(Boolean);

// Middleware
app.set('trust proxy', 1);
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.length === 0) {
      return callback(null, true);
    }

    const isAllowed = allowedOrigins.some((allowedOrigin) => origin === allowedOrigin || origin.startsWith(allowedOrigin));
    return isAllowed ? callback(null, true) : callback(new Error(`CORS blocked origin: ${origin}`));
  },
  credentials: true,
}));
app.use(express.json({ limit: BODY_LIMIT }));
app.use(express.urlencoded({ extended: true, limit: BODY_LIMIT }));

// Basic Route
app.get('/api/status', (req, res) => {
  res.json({
    status: 'Server is running normally',
    port: PORT,
    host: HOST,
    staticRoot: STATIC_ROOT || null,
    renderExternalUrl: process.env.RENDER_EXTERNAL_URL || null,
  });
});

// Example API endpoint
app.get('/api/data', (req, res) => {
  res.json({
    message: 'Hello from the backend!',
    profile: readStorageValue('profile'),
    synopsisCount: readStorageValue('synopsis').length,
    characterCount: readStorageValue('characters').length,
    manuscriptCount: readStorageValue('manuscripts').length,
  });
});

app.get('/api/storage/:key', (req, res) => {
  const { key } = req.params;
  if (!Object.prototype.hasOwnProperty.call(DEFAULT_STATE, key)) {
    return res.status(404).json({ error: 'Unknown storage key' });
  }

  res.json({ key, value: readStorageValue(key) });
});

app.put('/api/storage/:key', (req, res) => {
  const { key } = req.params;
  const { value } = req.body || {};

  if (!Object.prototype.hasOwnProperty.call(DEFAULT_STATE, key)) {
    return res.status(404).json({ error: 'Unknown storage key' });
  }

  if (value === undefined) {
    return res.status(400).json({ error: 'Missing value in request body' });
  }

  const nextValue = writeStorageValue(key, value);
  res.json({ key, value: nextValue });
});

if (STATIC_ROOT) {
  app.use(express.static(STATIC_ROOT, { extensions: ['html'] }));
}

app.use((req, res, next) => {
  if (req.method !== 'GET' || req.path.startsWith('/api/')) {
    return next();
  }

  if (!STATIC_ROOT) {
    return res.status(503).send('Frontend build output is missing. Run the frontend build first.');
  }

  const fallbackPath = path.join(STATIC_ROOT, '404.html');
  if (fs.existsSync(fallbackPath)) {
    return res.status(404).sendFile(fallbackPath);
  }

  return res.status(404).send('Not Found');
});

// Start Server
app.listen(PORT, HOST, () => {
  console.log(`Backend server is running on http://${HOST}:${PORT}`);
  if (process.env.RENDER_EXTERNAL_URL) {
    console.log(`Render external URL: ${process.env.RENDER_EXTERNAL_URL}`);
  }
});
