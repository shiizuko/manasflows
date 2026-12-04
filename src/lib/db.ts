import pg from "pg";
import { secret } from "./secrets.js";

// Read-only access to the product database (Kipon Unique), limited to one company per query.
// The limit is enforced by the database, not by this code or the model: the reader role only sees
// the views in the `manasflows` schema, and each view only returns rows of the company that a
// second role (the scoper) recorded for the reader's connection. See the Unique migration
// `*_workflow_auto_leitura.sql`. What this file adds is the plumbing and a few cheap limits.

export const VIEWS = `manasflows.pessoas(profile_id, full_name, email, role, status, archived_at, cargo, area, manager_profile_id, started_at, joined_at, hired_at, first_seen_at, last_sign_in_at, email_confirmed_at, is_platform_admin, locale)
manasflows.times(team_id, name, leader_profile_id, leader_since, parent_team_id)
manasflows.membros_de_time(team_id, profile_id, assigned_at)
manasflows.liderancas(leader_profile_id, member_profile_id, kind, team_id, is_primary, started_at, ended_at, source)
manasflows.modulos(module_id, enabled, updated_at)
manasflows.admins_de_modulo(module_id, profile_id)
manasflows.funcoes_de_acesso(function_id, name, base_persona, include_subtree, description)
manasflows.atribuicoes_de_acesso(function_id, profile_id, source, created_at)
manasflows.convites(email, full_name, role, status, cargo, team_id, created_at, expires_at)
manasflows.cadastros_pendentes(email, full_name, role, cargo, team_id, created_at)`;

const MAX_ROWS = 50;
// Which database: the prefix of the two connection secrets in SSM (production by default).
const PREFIX = () => process.env.UNIQUE_DB_SECRETS ?? "unique-db";
const MAX_SQL = 4000;

export interface ReadResult {
  rows: Record<string, unknown>[];
  truncated: boolean;
}

/** Undefined when the database connection is not configured, so triage runs without it. */
export async function dbConfigured(): Promise<boolean> {
  return Boolean((await secret(`${PREFIX()}-reader-url`)) && (await secret(`${PREFIX()}-scoper-url`)));
}

/** Refuses anything that is not one read statement. The database refuses writes anyway. */
export function checkSql(sql: string): string | undefined {
  const s = sql.trim().replace(/;\s*$/, "");
  if (!s) return "consulta vazia";
  if (s.length > MAX_SQL) return `consulta maior que ${MAX_SQL} caracteres`;
  if (s.includes(";")) return "uma consulta por vez";
  if (!/^(select|with)\b/i.test(s)) return "só SELECT";
  return undefined;
}

function connect(url: string): pg.Client {
  // The Supabase pooler presents a certificate signed by Supabase's own CA.
  return new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 8000 });
}

export async function readQuery(companyId: string, sql: string): Promise<ReadResult> {
  const problem = checkSql(sql);
  if (problem) throw new Error(problem);
  const body = sql.trim().replace(/;\s*$/, "");
  const reader = connect((await secret(`${PREFIX()}-reader-url`)) ?? "");
  const scoper = connect((await secret(`${PREFIX()}-scoper-url`)) ?? "");
  await reader.connect();
  let me: { pid: number; backend_start: string } | undefined;
  try {
    await scoper.connect();
    // As text: a JS Date drops the microseconds the view compares against.
    me = (await reader.query("select pid, backend_start::text as backend_start from pg_stat_activity where pid = pg_backend_pid()")).rows[0];
    if (!me) throw new Error("sessão do leitor não encontrada");
    await scoper.query(
      "insert into manasflows.scope (pid, backend_start, company_id) values ($1, $2::timestamptz, $3) on conflict (pid, backend_start) do update set company_id = excluded.company_id, set_at = now()",
      [me.pid, me.backend_start, companyId],
    );
    await reader.query("begin read only");
    await reader.query("set local statement_timeout = '5s'");
    const r = await reader.query(`select * from (${body}) q limit ${MAX_ROWS + 1}`);
    await reader.query("rollback");
    return { rows: r.rows.slice(0, MAX_ROWS), truncated: r.rows.length > MAX_ROWS };
  } finally {
    if (me) await scoper.query("delete from manasflows.scope where pid = $1 and backend_start = $2::timestamptz", [me.pid, me.backend_start]).catch(() => {});
    await Promise.allSettled([reader.end(), scoper.end()]);
  }
}
