import type { CloudUser } from '../../../../packages/contracts/src/cloud';
import { requireAdmin } from '../../../_lib/auth';
import { jsonOk } from '../../../_lib/http';
import type { AppPagesContext } from '../../../_lib/types';

export const onRequestGet: PagesFunction = async (context) => {
  const ctx = context as unknown as AppPagesContext;
  await requireAdmin(ctx.request, ctx.env);

  const url = new URL(ctx.request.url);
  const query = (url.searchParams.get('q') ?? '').trim();
  const status = url.searchParams.get('status') ?? 'all';

  let sql = `SELECT id, email, full_name, role, account_status, email_verified, created_at FROM users WHERE 1=1`;
  const binds: unknown[] = [];

  if (status === 'active' || status === 'suspended') {
    sql += ' AND account_status = ?';
    binds.push(status);
  }
  if (query) {
    sql += ' AND (email LIKE ? OR full_name LIKE ?)';
    binds.push(`%${query}%`, `%${query}%`);
  }
  sql += ' ORDER BY created_at DESC LIMIT 200';

  const res = await ctx.env.DB.prepare(sql).bind(...binds).all<Record<string, unknown>>();
  const users: CloudUser[] = (res.results ?? []).map((r) => ({
    id: String(r.id),
    email: String(r.email),
    fullName: String(r.full_name),
    role: r.role as CloudUser['role'],
    accountStatus: r.account_status as CloudUser['accountStatus'],
    emailVerified: Number(r.email_verified) === 1,
    createdAt: String(r.created_at),
  }));

  return jsonOk({ users }, ctx.data.requestId);
};
