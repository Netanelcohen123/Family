const STORAGE_CFG_KEY = 'family_hub_supabase_cfg_v1';
export const FAMILY_ID = 'main_family';

export function getSavedSupabaseConfig() {
  const envUrl = (import.meta.env?.VITE_SUPABASE_URL || '').trim();
  const envKey = (import.meta.env?.VITE_SUPABASE_ANON_KEY || '').trim();
  if (envUrl && envKey) {
    return {
      source: 'env',
      config: { url: envUrl.replace(/\/+$/, ''), anonKey: envKey },
    };
  }
  try {
    const raw = localStorage.getItem(STORAGE_CFG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.url && parsed?.anonKey) {
        return {
          source: 'local',
          config: { url: String(parsed.url).trim().replace(/\/+$/, ''), anonKey: String(parsed.anonKey).trim() },
        };
      }
    }
  } catch {
    // ignore storage parse errors
  }
  return { source: 'none', config: null };
}

export function saveSupabaseConfig(cfg) {
  const clean = {
    url: String(cfg?.url || '').trim().replace(/\/+$/, ''),
    anonKey: String(cfg?.anonKey || '').trim(),
  };
  localStorage.setItem(STORAGE_CFG_KEY, JSON.stringify(clean));
  return clean;
}

export function clearSupabaseConfig() {
  localStorage.removeItem(STORAGE_CFG_KEY);
}

function headers(anonKey) {
  return {
    apikey: anonKey,
    Authorization: `Bearer ${anonKey}`,
    'Content-Type': 'application/json',
    Prefer: 'resolution=merge-duplicates,return=representation',
  };
}

export async function listAllFamilyDocs(cfg, familyId = FAMILY_ID) {
  const endpoint = `${cfg.url}/rest/v1/family_docs?family_id=eq.${encodeURIComponent(familyId)}&select=id,collection,payload,created_at&order=created_at.asc`;
  const res = await fetch(endpoint, {
    method: 'GET',
    headers: {
      apikey: cfg.anonKey,
      Authorization: `Bearer ${cfg.anonKey}`,
    },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(text || `HTTP ${res.status}`);
  }
  return res.json();
}

export async function upsertFamilyDoc(cfg, collectionName, id, payload, familyId = FAMILY_ID) {
  const endpoint = `${cfg.url}/rest/v1/family_docs?on_conflict=id`;
  const row = {
    id,
    family_id: familyId,
    collection: collectionName,
    payload: payload ?? {},
    created_at: Number(payload?.createdAt) || Date.now(),
  };
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: headers(cfg.anonKey),
    body: JSON.stringify([row]),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(text || `HTTP ${res.status}`);
  }
  return res.json();
}

export async function deleteFamilyDoc(cfg, id) {
  const endpoint = `${cfg.url}/rest/v1/family_docs?id=eq.${encodeURIComponent(id)}`;
  const res = await fetch(endpoint, {
    method: 'DELETE',
    headers: {
      apikey: cfg.anonKey,
      Authorization: `Bearer ${cfg.anonKey}`,
    },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(text || `HTTP ${res.status}`);
  }
}

export function subscribeFamilyRealtime(cfg, onChange, familyId = FAMILY_ID) {
  let ws = null;
  let heartbeat = null;
  let reconnectTimer = null;
  let closed = false;

  const connect = () => {
    if (closed) return;
    const wsBase = cfg.url.replace(/^http/i, 'ws');
    const wsUrl = `${wsBase}/realtime/v1/websocket?apikey=${encodeURIComponent(cfg.anonKey)}&vsn=1.0.0`;
    try {
      ws = new WebSocket(wsUrl);
    } catch {
      reconnectTimer = setTimeout(connect, 4000);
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
                {
                  event: '*',
                  schema: 'public',
                  table: 'family_docs',
                  filter: `family_id=eq.${familyId}`,
                },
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
        if (msg?.event === 'postgres_changes') {
          onChange?.();
        }
      } catch {
        // ignore non-json frames
      }
    };

    ws.onclose = () => {
      if (heartbeat) clearInterval(heartbeat);
      if (!closed) reconnectTimer = setTimeout(connect, 4000);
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
