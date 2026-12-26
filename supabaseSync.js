const STORAGE_CFG_KEY = 'family_hub_supabase_cfg_v1';
const STORAGE_DISCONNECTED_KEY = 'family_hub_supabase_disconnected_v1';
export const FAMILY_ID = 'main_family';

export const DEFAULT_SUPABASE_URL = 'https://uwfikjsujdoisnephptz.supabase.co';
export const DEFAULT_SUPABASE_KEY = 'sb_publishable_ZoDh8C0PNpMylyAJmNuedA_EKXDjjQO';

export function sanitizeSupabaseUrl(raw = '') {
  let s = String(raw || '').trim();
  const match = s.match(/https?:\/\/[a-zA-Z0-9.-]+\.supabase\.co/i);
  if (match) {
    s = match[0];
  } else {
    s = s.replace(/[\[\]()<>\s]+/g, '');
  }
  return s.replace(/\/+$/, '');
}

export function sanitizeSupabaseKey(raw = '') {
  let s = String(raw || '').trim();
  s = s.replace(/^[`"'\[<(]+|[`"'\]>)]+$/g, '').trim();
  const pubMatch = s.match(/sb_publishable_[A-Za-z0-9_-]+/);
  if (pubMatch) return pubMatch[0];
  return s.replace(/\s+/g, '');
}

export function getSavedSupabaseConfig() {
  const envUrl = sanitizeSupabaseUrl(import.meta.env?.VITE_SUPABASE_URL || '');
  const envKey = sanitizeSupabaseKey(
    import.meta.env?.VITE_SUPABASE_ANON_KEY || import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY || ''
  );
  if (envUrl && envKey) {
    return { source: 'env', config: { url: envUrl, anonKey: envKey } };
  }

  try {
    const raw = localStorage.getItem(STORAGE_CFG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const url = sanitizeSupabaseUrl(parsed?.url || '');
      const anonKey = sanitizeSupabaseKey(parsed?.anonKey || '');
      if (url && anonKey) {
        return { source: 'local', config: { url, anonKey } };
      }
    }
  } catch {
    // ignore storage parse errors
  }

  let disconnected = false;
  try {
    disconnected = localStorage.getItem(STORAGE_DISCONNECTED_KEY) === '1';
  } catch {
    disconnected = false;
  }

  if (!disconnected) {
    return {
      source: 'default',
      config: { url: DEFAULT_SUPABASE_URL, anonKey: DEFAULT_SUPABASE_KEY },
    };
  }

  return { source: 'none', config: null };
}

export function saveSupabaseConfig(cfg) {
  const clean = {
    url: sanitizeSupabaseUrl(cfg?.url || ''),
    anonKey: sanitizeSupabaseKey(cfg?.anonKey || ''),
  };
  localStorage.removeItem(STORAGE_DISCONNECTED_KEY);
  localStorage.setItem(STORAGE_CFG_KEY, JSON.stringify(clean));
  return clean;
}

export function clearSupabaseConfig() {
  localStorage.removeItem(STORAGE_CFG_KEY);
  localStorage.setItem(STORAGE_DISCONNECTED_KEY, '1');
}

function buildHeaders(anonKey, includeMerge = false) {
  const h = {
    apikey: anonKey,
    Authorization: `Bearer ${anonKey}`,
  };
  if (includeMerge) {
    h['Content-Type'] = 'application/json';
    h.Prefer = 'resolution=merge-duplicates,return=representation';
  }
  return h;
}

function formatHttpError(status, text) {
  const clean = String(text || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  if (status === 404) {
    return `404: לא נמצאה טבלת family_docs או כתובת שגויה (${clean.slice(0, 120)})`;
  }
  if (status === 401 || status === 403) {
    return `${status}: הרשאת API נדחתה — בדוק את ה-Key ואת RLS של family_docs`;
  }
  return clean ? `HTTP ${status}: ${clean.slice(0, 140)}` : `HTTP ${status}`;
}

export async function listAllFamilyDocs(cfg, familyId = FAMILY_ID) {
  const url = sanitizeSupabaseUrl(cfg?.url || '');
  const anonKey = sanitizeSupabaseKey(cfg?.anonKey || '');
  if (!url || !anonKey) throw new Error('חסר URL או מפתח Supabase תקין');

  const endpoint = `${url}/rest/v1/family_docs?family_id=eq.${encodeURIComponent(familyId)}&select=id,collection,payload,created_at&order=created_at.asc`;
  const res = await fetch(endpoint, { method: 'GET', headers: buildHeaders(anonKey, false) });
  if (!res.ok) throw new Error(formatHttpError(res.status, await res.text().catch(() => '')));
  return res.json();
}

export async function upsertFamilyDoc(cfg, collectionName, id, payload, familyId = FAMILY_ID) {
  const url = sanitizeSupabaseUrl(cfg?.url || '');
  const anonKey = sanitizeSupabaseKey(cfg?.anonKey || '');
  if (!url || !anonKey) throw new Error('חסר URL או מפתח Supabase תקין');

  const endpoint = `${url}/rest/v1/family_docs?on_conflict=id`;
  const row = {
    id,
    family_id: familyId,
    collection: collectionName,
    payload: payload ?? {},
    created_at: Number(payload?.createdAt) || Date.now(),
  };
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: buildHeaders(anonKey, true),
    body: JSON.stringify([row]),
  });
  if (!res.ok) throw new Error(formatHttpError(res.status, await res.text().catch(() => '')));
  return res.json();
}

export async function deleteFamilyDoc(cfg, id) {
  const url = sanitizeSupabaseUrl(cfg?.url || '');
  const anonKey = sanitizeSupabaseKey(cfg?.anonKey || '');
  if (!url || !anonKey) throw new Error('חסר URL או מפתח Supabase תקין');

  const endpoint = `${url}/rest/v1/family_docs?id=eq.${encodeURIComponent(id)}`;
  const res = await fetch(endpoint, { method: 'DELETE', headers: buildHeaders(anonKey, false) });
  if (!res.ok) throw new Error(formatHttpError(res.status, await res.text().catch(() => '')));
}

export function subscribeFamilyRealtime(cfg, onChange, familyId = FAMILY_ID) {
  let ws = null;
  let heartbeat = null;
  let reconnectTimer = null;
  let closed = false;

  const url = sanitizeSupabaseUrl(cfg?.url || '');
  const anonKey = sanitizeSupabaseKey(cfg?.anonKey || '');
  if (!url || !anonKey) return () => {};

  const connect = () => {
    if (closed) return;
    const wsBase = url.replace(/^http/i, 'ws');
    const wsUrl = `${wsBase}/realtime/v1/websocket?apikey=${encodeURIComponent(anonKey)}&vsn=1.0.0`;
    try {
      ws = new WebSocket(wsUrl);
    } catch {
      reconnectTimer = setTimeout(connect, 5000);
      return;
    }

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          topic: 'realtime:public:family_docs',
          event: 'phx_join',
          payload: {
            config: {
              postgres_changes: [
                { event: '*', schema: 'public', table: 'family_docs', filter: `family_id=eq.${familyId}` },
              ],
            },
          },
          ref: '1',
        })
      );
      heartbeat = setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: String(Date.now()) }));
        }
      }, 25000);
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg?.event === 'postgres_changes') onChange?.();
      } catch {
        // ignore
      }
    };

    ws.onclose = () => {
      if (heartbeat) clearInterval(heartbeat);
      if (!closed) reconnectTimer = setTimeout(connect, 5000);
    };

    ws.onerror = () => {
      try {
        ws.close();
      } catch {
        // ignore
      }
    };
  };

  connect();
  return () => {
    closed = true;
    if (heartbeat) clearInterval(heartbeat);
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (ws) {
      try {
        ws.close();
      } catch {
        // ignore
      }
    }
  };
}
