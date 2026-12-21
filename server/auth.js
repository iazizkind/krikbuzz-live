// Login tokens (JWT) and the middleware that protects routes.
import jwt from 'jsonwebtoken';
import config from './config.js';

// Creates a signed token that says who the user is and what role they have.
// Because it is signed with our secret, nobody can change the role inside it.
export function createToken(user) {
  return jwt.sign(
    { userId: String(user._id), name: user.name, role: user.role },
    config.jwtSecret,
    { expiresIn: '7d' }
  );
}

// Reads "Authorization: Bearer <token>" and returns the user info, or null.
export function readToken(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length);
  try {
    return jwt.verify(token, config.jwtSecret);
  } catch {
    return null; // expired or fake token
  }
}

// Middleware: the request must have a valid token.
export function requireAuth(req, res, next) {
  const user = readToken(req);
  if (!user) {
    return res.status(401).json({ error: 'Please log in first' });
  }
  req.user = user; // { userId, name, role }
  next();
}

// Middleware: the logged-in user must be an admin. Checked on the SERVER,
// so hiding a button in the UI is not the only protection.
export function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admins only' });
  }
  next();
}
