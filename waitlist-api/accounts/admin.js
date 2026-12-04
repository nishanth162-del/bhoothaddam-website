// Admin API: who joined, who signed up, and manual course access (grant / revoke).
// Only signed-in users whose email is in ADMIN_EMAILS (comma-separated env var) get in. Everyone else: 403.
import { currentUser, normEmail, validEmail, WAITLIST_KEYS } from './handlers.js';

export const parseAdmins = (v = process.env.ADMIN_EMAILS || '') => new Set(v.split(',').map(normEmail).filter(Boolean));
const COURSES = Object.keys(WAITLIST_KEYS); // 'c1', 'one-on-one'
const bad = (error, status = 400) => ({ status, json: { ok: false, error } });

async function requireAdmin(token, deps) {
  const user = await currentUser(token, deps);
  if (!user) return { fail: bad('signed out', 401) };
  if (!deps.admins?.has(user.email)) { deps.log.warn(`admin refused user=${user.id}`); return { fail: bad('not an admin', 403) }; }
  return { admin: user };
}

/** Wraps a handler: admin check + one error path. */
const adminOnly = (name, fn) => async (ctx, deps) => {
  try {
    const { admin, fail } = await requireAdmin(ctx.token, deps);
    if (fail) return fail;
    return await fn(ctx, deps, admin);
  } catch (e) { deps.log.error(`ADMIN ${name} FAILED: ${e.message}`); return bad('server error', 500); }
};

export const handleAdminSummary = adminOnly('summary', async (_ctx, { store }) => ({ status: 200, json: { ok: true, ...(await store.adminSummary()) } }));
export const handleAdminSignups = adminOnly('signups', async (_ctx, { store }) => {
  const signups = await store.listSignups(); return { status: 200, json: { ok: true, count: signups.length, signups } };
});
export const handleAdminOrders = adminOnly('orders', async (_ctx, { pay }) => {
  const r = pay ? await pay.listOrders() : { orders: [], paidCount: 0, paidPaise: 0 };
  return { status: 200, json: { ok: true, count: r.orders.length, ...r } };
});
export const handleAdminUsers = adminOnly('users', async (_ctx, { store }) => {
  const users = await store.listUsers(); return { status: 200, json: { ok: true, count: users.length, users } };
});

/** POST /api/admin/access { email, courseId, grant: true|false, note? } — the person must have signed in once. */
export const handleAdminAccess = adminOnly('access', async ({ body }, deps, admin) => {
  const { store, log } = deps;
  const email = normEmail(body?.email); const courseId = body?.courseId; const grant = body?.grant !== false;
  if (!validEmail(email)) return bad('Enter a valid email.');
  if (!COURSES.includes(courseId)) return bad('Unknown course.');
  const user = await store.findUserByEmail(email);
  if (!user) return bad('No account with that email yet. Ask them to sign in once first.', 404);
  if (grant) {
    const row = await store.grantEntitlement({ userId: user.id, courseId, grantedBy: admin.email, note: typeof body?.note === 'string' ? body.note.slice(0, 200) : null });
    log.info(`access GRANTED course=${courseId} user=${user.id} by=${admin.id}${row ? '' : ' (already had it)'}`);
    if (row) await deps.pay?.audit({ actor: `admin:${admin.id}`, action: 'grant', userId: user.id, details: { courseId, note: body?.note ?? null } });
    return { status: 200, json: { ok: true, changed: !!row } };
  }
  const n = await store.revokeEntitlement({ userId: user.id, courseId });
  log.info(`access REVOKED course=${courseId} user=${user.id} by=${admin.id} (${n})`);
  if (n > 0) await deps.pay?.audit({ actor: `admin:${admin.id}`, action: 'revoke', userId: user.id, details: { courseId } });
  return { status: 200, json: { ok: true, changed: n > 0 } };
});
