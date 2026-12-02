import { NextFunction, Request, Response } from 'express';
import { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import { getOrCreateUser } from '../db/users.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
}

export async function verifyBearerOrRawToken(token: string): Promise<DecodedIdToken | null> {
  const clean = token?.trim();
  if (!clean) return null;
  try {
    const decoded = await adminAuth.verifyIdToken(clean);
    await getOrCreateUser(
      decoded.uid,
      decoded.email || `${decoded.uid}@firebase.user`,
      decoded.name || null
    );
    return decoded;
  } catch (err) {
    console.error('[Auth] Error verifying Firebase ID token:', err);
    return null;
  }
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  let token: string | null = null;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice('Bearer '.length).trim();
  } else if (typeof req.query?.token === 'string' && req.path.endsWith('/events')) {
    token = req.query.token.trim();
  }

  if (!token) {
    return res.status(401).json({
      success: false,
      authRequired: true,
      error: 'Unauthorized: Sign in with Google to sync with the cloud database.',
    });
  }

  const decodedToken = await verifyBearerOrRawToken(token);
  if (!decodedToken) {
    return res.status(401).json({
      success: false,
      authRequired: true,
      error: 'Unauthorized: Invalid or expired authentication token.',
    });
  }

  req.user = decodedToken;
  next();
};
