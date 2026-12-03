import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import prisma from '../lib/prisma';
import { jwtSecret, jwtAlgorithm } from '../config';

export interface AuthRequest extends Request {
    user?: {
      id: string;
      username: string;
      role: 'ADMIN' | 'COLLECTOR';
    };
}

export async function authMiddleware(req: AuthRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'No token provided' });
  }

  const token = authHeader.split(' ')[1];

  let decoded: { id?: string };
  try {
    decoded = jwt.verify(token, jwtSecret, { algorithms: [jwtAlgorithm] }) as { id?: string };
  } catch {
    return res.status(401).json({ error: 'Invalid token' });
  }

  if (!decoded?.id) {
    return res.status(401).json({ error: 'Invalid token' });
  }

  try {
    // Always load the user from the DB so deleted users lose access immediately
    // and role changes (e.g. ADMIN -> COLLECTOR) take effect without re-login.
    const user = await prisma.user.findUnique({
      where: { id: decoded.id },
      select: { id: true, username: true, role: true },
    });

    if (!user) {
      return res.status(401).json({ error: 'Invalid token' });
    }

    req.user = user;
    next();
  } catch (error) {
    console.error('Auth lookup error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

export function adminOnly(req: AuthRequest, res: Response, next: NextFunction) {
  if (req.user?.role !== 'ADMIN') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
}
