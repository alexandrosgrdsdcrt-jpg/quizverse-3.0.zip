import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import OpenAI from 'openai';
import { createServer } from 'node:http';
import { Server as SocketServer } from 'socket.io';
import { createClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';

const app = express();
const httpServer = createServer(app);
const PORT = Number(process.env.PORT || 10000);
const MODEL = process.env.OPENAI_MODEL || 'gpt-6.3-astra';
const openai = process.env.OPENAI_API_KEY ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY }) : null;
const supabase = process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
  ? createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } }) : null;

const allowedOrigins = (process.env.FRONTEND_ORIGIN || '*').split(',').map(s => s.trim());
const originAllowed = origin => !origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin) || origin.endsWith('.codepen.io');
app.use(cors({ origin(origin, cb) { cb(null, originAllowed(origin)); }, credentials: true }));
app.use(express.json({ limit: '30kb' }));
app.use('/api/', rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false }));

app.get('/api/health', (_req, res) => res.json({ ok: true, name: 'Quizverse API', version: '3.0.0', aiConfigured: Boolean(openai), leaderboardPersistent: Boolean(supabase), date: new Date().toISOString() }));

const categories = ['Géographie','Histoire','Divertissement','Littérature','Sport','Sciences'];
const schema = {
  type: 'object', additionalProperties: false,
  properties: { questions: { type: 'array', items: {
    type: 'object', additionalProperties: false,
    properties: {
      category: { type: 'string', enum: categories },
      difficulty: { type: 'string', enum: ['Facile','Moyen','Difficile'] },
      question: { type: 'string' },
      choices: { type: 'array', items: { type: 'string' } },
      answerIndex: { type: 'integer' },
      explanation: { type: 'string' },
      hint: { type: 'string' },
      sourceTitle: { type: 'string' },
      sourceUrl: { type: 'string' },
      sourceDate: { type: 'string' }
    },
    required: ['category','difficulty','question','choices','answerIndex','explanation','hint','sourceTitle','sourceUrl','sourceDate']
  } } }, required: ['questions']
};

function cleanQuestions(data, count) {
  if (!data || !Array.isArray(data.questions)) throw new Error('Réponse IA invalide.');
  const clean = data.questions.filter(q =>
    categories.includes(q.category) && typeof q.question === 'string' &&
    Array.isArray(q.choices) && q.choices.length === 4 &&
    q.choices.every(x => typeof x === 'string' && x.length < 150) &&
    Number.isInteger(q.answerIndex) && q.answerIndex >= 0 && q.answerIndex < 4 &&
    typeof q.explanation === 'string'
  ).slice(0, count);
  if (!clean.length) throw new Error('Aucune question exploitable générée.');
  return clean.map((q, i) => ({
    id: crypto.randomUUID(), ...q,
    sourceUrl: /^https:\/\//i.test(q.sourceUrl) ? q.sourceUrl : '',
    sourceTitle: q.sourceTitle || '',
    sourceDate: q.sourceDate || ''
  }));
}

app.post('/api/quiz/generate', async (req, res) => {
  try {
    if (!openai) return res.status(503).json({ error: 'IA non configurée : ajoute OPENAI_API_KEY dans les variables du serveur.' });
    const category = categories.includes(req.body.category) ? req.body.category : 'Mélange';
    const difficulty = ['Facile','Moyen','Difficile','Toutes'].includes(req.body.difficulty) ? req.body.difficulty : 'Toutes';
    const count = Math.min(12, Math.max(3, Number(req.body.count) || 8));
    const newsMode = req.body.mode === 'news' || req.body.mode === 'daily';
    const date = new Date().toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' });
    const system = `Tu es Quizverse, rédacteur de quiz de culture générale en français. Crée des questions exactes, pédagogiques, variées et adaptées à un public adolescent. Chaque question a exactement 4 choix distincts, un seul correct, answerIndex correspondant à la position du bon choix (0 à 3), une explication concise et un indice qui ne révèle pas directement la réponse. Ne répète aucune question dans le même lot. Pour l'actualité, base chaque question uniquement sur des faits confirmés et des sources fiables consultées avec la recherche web. N'invente jamais de date, de résultat, de citation ou d'URL. Si un fait est incertain ou contradictoire, ne l'utilise pas. Les questions doivent porter sur les six catégories : ${categories.join(', ')}.`;
    const user = newsMode
      ? `Nous sommes le ${date}. Recherche sur le Web des événements récents et vérifiés, principalement des 30 derniers jours, en France et dans le monde. Génère ${count} questions d'actualité réparties autant que possible dans ${category === 'Mélange' ? categories.join(', ') : category}. La question doit indiquer clairement le contexte temporel quand nécessaire. Ajoute sourceTitle, sourceUrl https valide et sourceDate (date de publication ou date de l'événement) pour chaque question. Difficulté : ${difficulty}.`
      : `Génère ${count} questions originales de culture générale dans ${category === 'Mélange' ? 'un mélange équilibré de ' + categories.join(', ') : category}. Difficulté : ${difficulty}. Privilégie des faits stables et vérifiables. Pour les questions non liées à l'actualité, sourceTitle, sourceUrl et sourceDate peuvent être des chaînes vides.`;
    const response = await openai.responses.create({
      model: MODEL,
      ...(newsMode ? { tools: [{ type: 'web_search' }], tool_choice: 'required', include: ['web_search_call.action.sources'] } : {}),
      input: [{ role: 'system', content: system }, { role: 'user', content: user }],
      text: { format: { type: 'json_schema', name: 'quiz_questions', strict: true, schema } },
      max_output_tokens: 5000
    });
    const parsed = JSON.parse(response.output_text);
    const questions = cleanQuestions(parsed, count);
    res.json({ questions, mode: newsMode ? 'news' : 'classic', generatedAt: new Date().toISOString(), model: MODEL });
  } catch (error) {
    console.error('quiz/generate:', error);
    res.status(500).json({ error: 'Impossible de générer le quiz. Réessaie dans un instant.' });
  }
});

app.post('/api/coach', async (req, res) => {
  try {
    if (!openai) return res.status(503).json({ error: 'IA non configurée.' });
    const body = req.body || {};
    const safeStats = Array.isArray(body.stats) ? body.stats.slice(0, 6).map(s => ({ category: String(s.category).slice(0,30), correct: Number(s.correct)||0, total: Number(s.total)||0 })) : [];
    const response = await openai.responses.create({
      model: MODEL,
      input: [
        { role: 'system', content: 'Tu es le coach pédagogique de Quizverse. Réponds en français, avec bienveillance, de façon motivante, précise et courte. Analyse uniquement les statistiques fournies. Ne prétends pas connaître des informations non fournies. Donne un point fort, un axe de progression et un mini-défi concret.' },
        { role: 'user', content: JSON.stringify({ score: Number(body.score)||0, accuracy: Number(body.accuracy)||0, bestCombo: Number(body.bestCombo)||0, stats: safeStats }) }
      ], max_output_tokens: 250
    });
    res.json({ advice: response.output_text });
  } catch (error) {
    console.error('coach:', error);
    res.status(500).json({ error: 'Le coach est momentanément indisponible.' });
  }
});

app.get('/api/leaderboard', async (_req, res) => {
  try {
    if (!supabase) return res.json({ scores: [], persistent: false, note: 'Configure Supabase pour activer le classement partagé et persistant.' });
    const { data, error } = await supabase.from('quizverse_scores').select('nickname,score,accuracy,category,created_at').order('score', { ascending: false }).limit(20);
    if (error) throw error;
    res.json({ scores: data, persistent: true });
  } catch (error) { console.error(error); res.status(500).json({ error: 'Classement indisponible.' }); }
});

app.post('/api/leaderboard', async (req, res) => {
  try {
    if (!supabase) return res.status(503).json({ error: 'Classement partagé non configuré. Ajoute Supabase au serveur.' });
    const nickname = String(req.body.nickname || '').trim().replace(/[<>]/g, '').slice(0,18);
    const score = Math.max(0, Math.min(1000000, Math.floor(Number(req.body.score)||0)));
    const accuracy = Math.max(0, Math.min(100, Math.floor(Number(req.body.accuracy)||0)));
    const category = categories.includes(req.body.category) ? req.body.category : 'Mélange';
    if (nickname.length < 2) return res.status(400).json({ error: 'Pseudo : 2 à 18 caractères.' });
    const { error } = await supabase.from('quizverse_scores').insert({ nickname, score, accuracy, category });
    if (error) throw error;
    res.json({ ok: true });
  } catch (error) { console.error(error); res.status(500).json({ error: 'Impossible d’enregistrer le score.' }); }
});

// Multijoueur temps réel : salons courts en mémoire (ils disparaissent si le serveur redémarre).
const io = new SocketServer(httpServer, { cors: { origin: (origin, cb) => cb(null, originAllowed(origin)), methods: ['GET','POST'] } });
const rooms = new Map();
const makeCode = () => Math.random().toString(36).slice(2,6).toUpperCase();
function publicRoom(room) { return { code: room.code, hostId: room.hostId, started: room.started, players: [...room.players.values()].map(p => ({ id:p.id, nickname:p.nickname, score:p.score, ready:p.ready })) }; }
io.on('connection', socket => {
  socket.on('room:create', ({ nickname } = {}, cb = () => {}) => {
    const code = makeCode();
    const name = String(nickname || 'Joueur').replace(/[<>]/g,'').slice(0,18);
    const room = { code, hostId: socket.id, started:false, players:new Map(), question:null, answers:new Map() };
    room.players.set(socket.id, { id:socket.id, nickname:name, score:0, ready:true });
    rooms.set(code, room); socket.join(code); socket.data.room = code;
    cb({ ok:true, room:publicRoom(room) });
  });
  socket.on('room:join', ({ code, nickname } = {}, cb = () => {}) => {
    const room = rooms.get(String(code||'').toUpperCase());
    if (!room) return cb({ ok:false, error:'Salon introuvable.' });
    if (room.started) return cb({ ok:false, error:'La partie a déjà commencé.' });
    if (room.players.size >= 8) return cb({ ok:false, error:'Salon complet (8 joueurs maximum).' });
    const name = String(nickname || 'Joueur').replace(/[<>]/g,'').slice(0,18);
    room.players.set(socket.id, { id:socket.id, nickname:name, score:0, ready:true });
    socket.join(room.code); socket.data.room = room.code;
    io.to(room.code).emit('room:update', publicRoom(room));
    cb({ ok:true, room:publicRoom(room) });
  });
  socket.on('room:start', ({ questions } = {}, cb = () => {}) => {
    const room = rooms.get(socket.data.room);
    if (!room || room.hostId !== socket.id) return cb({ ok:false, error:'Seul l’hôte peut lancer la partie.' });
    if (!Array.isArray(questions) || questions.length < 3) return cb({ ok:false, error:'Il faut au moins 3 questions.' });
    room.started = true; room.questions = questions.slice(0,12); room.index = 0;
    room.players.forEach(p => p.score = 0);
    io.to(room.code).emit('room:started', { room:publicRoom(room), total:room.questions.length, question:room.questions[0] });
    cb({ ok:true });
  });
  socket.on('room:answer', ({ answerIndex } = {}, cb = () => {}) => {
    const room = rooms.get(socket.data.room);
    if (!room || !room.started || room.answers.has(socket.id)) return cb({ ok:false });
    const q = room.questions[room.index];
    const right = Number(answerIndex) === q.answerIndex;
    const player = room.players.get(socket.id);
    if (right) player.score += 100;
    room.answers.set(socket.id, right);
    io.to(room.code).emit('room:progress', { answered:room.answers.size, total:room.players.size });
    cb({ ok:true, correct:right, answerIndex:q.answerIndex, score:player.score });
  });
  socket.on('room:next', (_data, cb = () => {}) => {
    const room = rooms.get(socket.data.room);
    if (!room || room.hostId !== socket.id) return cb({ ok:false });
    if (room.answers.size < room.players.size) return cb({ ok:false, error:'Attends que tous les joueurs répondent.' });
    room.index++;
    if (room.index >= room.questions.length) {
      room.started = false;
      io.to(room.code).emit('room:finished', publicRoom(room));
    } else {
      room.answers.clear();
      io.to(room.code).emit('room:question', { index:room.index, total:room.questions.length, question:room.questions[room.index] });
    }
    cb({ ok:true });
  });
  socket.on('disconnect', () => {
    const room = rooms.get(socket.data.room);
    if (!room) return;
    room.players.delete(socket.id);
    if (!room.players.size) rooms.delete(room.code);
    else {
      if (room.hostId === socket.id) room.hostId = room.players.keys().next().value;
      io.to(room.code).emit('room:update', publicRoom(room));
    }
  });
});

httpServer.listen(PORT, '0.0.0.0', () => console.log(`Quizverse API listening on ${PORT}`));
