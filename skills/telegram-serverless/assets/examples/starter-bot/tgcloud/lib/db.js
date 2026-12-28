import { db } from 'sdk';
import { eq, sql } from 'sdk/db';
import { users, processedUpdates } from '../schema.js';

/**
 * Returns true if this update_id was already recorded (idempotency guard).
 */
export async function markUpdateProcessed(updateId) {
  if (typeof updateId !== 'number') return false;
  const existing = await db
    .select()
    .from(processedUpdates)
    .where(eq(processedUpdates.updateId, updateId))
    .get();
  if (existing) return true;

  await db.insert(processedUpdates).values({ updateId }).onConflictDoNothing().run();
  return false;
}

export async function upsertUser(from) {
  const [row] = await db
    .insert(users)
    .values({
      id: from.id,
      firstName: from.first_name ?? null,
      username: from.username ?? null,
      taps: 0,
    })
    .onConflictDoUpdate({
      target: users.id,
      set: {
        firstName: from.first_name ?? null,
        username: from.username ?? null,
      },
    })
    .returning()
    .run();
  return row;
}

export async function incrementTaps(userId) {
  const [row] = await db
    .update(users)
    .set({ taps: sql`${users.taps} + 1` })
    .where(eq(users.id, userId))
    .returning()
    .run();
  return row;
}
