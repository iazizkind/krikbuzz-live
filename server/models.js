// All MongoDB collections ("models") used by the app, in one file.
import mongoose from 'mongoose';

// ---------- Users ----------
const userSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    name: { type: String, required: true, trim: true },
    role: { type: String, enum: ['fan', 'admin'], default: 'fan' },
  },
  { timestamps: true }
);

// ---------- Matches ----------
// We only have one match, "demo", but the code works for any id.
const matchSchema = new mongoose.Schema({
  _id: { type: String }, // e.g. "demo"
  title: String,
  teams: [String], // two team names
});

// ---------- Balls (every delivery) ----------
const ballSchema = new mongoose.Schema({
  matchId: { type: String, required: true },
  seq: { type: Number, required: true }, // 1, 2, 3 ... never repeats for a match
  game: Number, // the demo match loops forever: game 1, game 2, ...
  innings: Number, // 1 or 2
  over: Number, // 0-based over index (over 0 = the first over)
  ballInOver: Number, // legal balls bowled in this over after this ball (0-6)
  battingTeam: String,
  bowlingTeam: String,
  batter: String,
  bowler: String,
  runs: Number, // runs off the bat
  extras: Number, // wide / no-ball runs
  extraType: { type: String, default: null }, // null, "wide" or "noball"
  isLegal: Boolean, // wides and no-balls are NOT legal balls
  isWicket: Boolean,
  wicketType: { type: String, default: null },
  score: {
    runs: Number,
    wickets: Number,
    overs: String, // e.g. "4.3"
    runRate: Number,
  },
  target: { type: Number, default: null }, // only in the 2nd innings
  overEnd: Boolean,
  inningsEnd: Boolean,
  matchEnd: Boolean,
  result: { type: String, default: null },
  commentary: String,
  commentarySource: { type: String, default: 'template' }, // "template" or "ai"
  createdAt: { type: Date, default: Date.now },
});
// The same seq can never be saved twice for one match.
ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });
ballSchema.index({ matchId: 1, game: 1, innings: 1 });

// ---------- Predictions ----------
const predictionSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true },
    game: Number,
    innings: Number,
    over: Number,
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    userName: String,
    bucket: { type: String, enum: ['0-5', '6-10', '11+'], required: true },
    scored: { type: Boolean, default: false },
    points: { type: Number, default: 0 },
    actualRuns: { type: Number, default: null },
  },
  { timestamps: true }
);
// One prediction per fan per over. MongoDB itself rejects a second one.
predictionSchema.index({ matchId: 1, game: 1, innings: 1, over: 1, userId: 1 }, { unique: true });

// ---------- Chat messages ----------
const chatMessageSchema = new mongoose.Schema({
  matchId: { type: String, required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  userName: String,
  text: String,
  blocked: { type: Boolean, default: false }, // kept for moderation history
  blockReason: { type: String, default: null },
  createdAt: { type: Date, default: Date.now },
});
chatMessageSchema.index({ matchId: 1, createdAt: -1 });

// ---------- AI innings summaries (good-to-have G2) ----------
const summarySchema = new mongoose.Schema({
  matchId: String,
  game: Number,
  innings: Number,
  team: String,
  summary: String,
  highlights: [String],
  source: String, // "ai" or "template"
  createdAt: { type: Date, default: Date.now },
});

// ---------- Push notification subscriptions (bonus) ----------
// One row per phone/browser that turned on wicket alerts.
const pushSubscriptionSchema = new mongoose.Schema({
  matchId: String,
  endpoint: { type: String, required: true, unique: true }, // the browser's push address
  keys: { p256dh: String, auth: String }, // used to encrypt the message
  createdAt: { type: Date, default: Date.now },
});

// ---------- App settings (e.g. the push notification keys) ----------
const settingSchema = new mongoose.Schema({
  _id: String,
  value: mongoose.Schema.Types.Mixed,
});

export const User = mongoose.model('User', userSchema);
export const PushSubscription = mongoose.model('PushSubscription', pushSubscriptionSchema);
export const Setting = mongoose.model('Setting', settingSchema);
export const Match = mongoose.model('Match', matchSchema);
export const Ball = mongoose.model('Ball', ballSchema);
export const Prediction = mongoose.model('Prediction', predictionSchema);
export const ChatMessage = mongoose.model('ChatMessage', chatMessageSchema);
export const Summary = mongoose.model('Summary', summarySchema);

// Turns a user document into the safe object we send to the browser
// (never send the password hash!).
export function publicUser(user) {
  return { id: String(user._id), email: user.email, name: user.name, role: user.role };
}
