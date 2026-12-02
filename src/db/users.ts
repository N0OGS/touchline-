import { db } from './index.ts';
import { users } from './schema.ts';

export async function getOrCreateUser(uid: string, email: string, displayName?: string | null) {
  try {
    const safeEmail = (email || `${uid}@firebase.user`).trim();
    const safeDisplayName = displayName ? String(displayName).trim() : null;
    const result = await db
      .insert(users)
      .values({
        uid,
        email: safeEmail,
        displayName: safeDisplayName,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: safeEmail,
          ...(safeDisplayName ? { displayName: safeDisplayName } : {}),
        },
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error('Database operation failed in getOrCreateUser:', error);
    throw new Error('Database operation failed. Please try again later.', { cause: error });
  }
}
