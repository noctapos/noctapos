/* Tracker prospek WA Outreach. Dijaga _middleware.js.
   GET    /api/admin/prospects          -> semua prospek
   POST   /api/admin/prospects  [..]    -> tambah / ubah (data yang lebih lama tidak menimpa yang lebih baru)
   DELETE /api/admin/prospects?id=xxx   -> hapus */
import { HttpError, handle, json, readJson } from '../../_lib/shared.js';

const str = (v, max) => String(v == null ? '' : v).slice(0, max);
const pick = (v, list) => (list.includes(v) ? v : list[0]);

function clean(p) {
  if (!p || !/^[\w-]{1,60}$/.test(p.id)) throw new HttpError(400, 'Data prospek tidak valid.');
  const updatedAt = Number(p.updatedAt) || Number(p.createdAt) || Date.now();
  return {
    id: p.id,
    greeting: str(p.greeting === undefined ? 'Bos' : p.greeting, 20),
    nama: str(p.nama, 100),
    usaha: str(p.usaha, 100),
    biz: pick(p.biz, ['konter', 'ritel', 'fnb', 'umum']),
    pkg: pick(p.pkg, ['starter', 'pro', 'ultimate']),
    stage: pick(p.stage, ['awal', 'followup', 'aktivasi']),
    catatan: str(p.catatan, 500),
    status: pick(p.status, ['sudah_dichat', 'respon', 'trial', 'lunas', 'skip']),
    sebutRahmatika: p.sebutRahmatika !== false,
    createdAt: Number(p.createdAt) || updatedAt,
    updatedAt
  };
}

export const onRequestGet = ({ env }) => handle(async () => {
  const { results } = await env.DB.prepare('SELECT data FROM prospects ORDER BY updated_at DESC').all();
  return json(results.map((r) => JSON.parse(r.data)));
});

export const onRequestPost = ({ request, env }) => handle(async () => {
  const arr = await readJson(request, 1_500_000);
  if (!Array.isArray(arr) || arr.length > 500) throw new HttpError(400, 'Format salah.');
  /* satu query untuk banyak baris, supaya tidak mentok batas query D1 */
  await env.DB.prepare(
    "INSERT INTO prospects (id, data, updated_at) " +
    "SELECT json_extract(value, '$.id'), value, json_extract(value, '$.updatedAt') FROM json_each(?1) WHERE true " +
    "ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at WHERE excluded.updated_at >= prospects.updated_at"
  ).bind(JSON.stringify(arr.map(clean))).run();
  return json({ ok: true });
});

export const onRequestDelete = ({ request, env }) => handle(async () => {
  const id = new URL(request.url).searchParams.get('id');
  if (!id) throw new HttpError(400, 'id wajib diisi.');
  await env.DB.prepare('DELETE FROM prospects WHERE id = ?1').bind(id).run();
  return json({ ok: true });
});
