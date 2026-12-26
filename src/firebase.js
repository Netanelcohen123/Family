import { initializeApp, getApps } from 'firebase/app';
import { getFirestore, enableIndexedDbPersistence } from 'firebase/firestore';

const CONFIG_STORAGE_KEY = 'family_hub_firebase_config_v1';

const ENV_CONFIG = {
  apiKey: (import.meta.env.VITE_FIREBASE_API_KEY || '').trim(),
  authDomain: (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '').trim(),
  projectId: (import.meta.env.VITE_FIREBASE_PROJECT_ID || '').trim(),
  storageBucket: (import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || '').trim(),
  messagingSenderId: (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '').trim(),
  appId: (import.meta.env.VITE_FIREBASE_APP_ID || '').trim(),
};

export function getSavedFirebaseConfig() {
  if (ENV_CONFIG.apiKey && ENV_CONFIG.projectId) {
    return { config: ENV_CONFIG, source: 'env' };
  }
  try {
    const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.apiKey && parsed?.projectId) {
        return { config: parsed, source: 'local' };
      }
    }
  } catch {
    // ignore
  }
  return { config: null, source: 'none' };
}

export function saveFirebaseConfig(config) {
  const cleaned = {
    apiKey: (config.apiKey || '').trim(),
    authDomain: (config.authDomain || '').trim(),
    projectId: (config.projectId || '').trim(),
    storageBucket: (config.storageBucket || '').trim(),
    messagingSenderId: (config.messagingSenderId || '').trim(),
    appId: (config.appId || '').trim(),
  };
  localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(cleaned));
}

export function clearFirebaseConfig() {
  localStorage.removeItem(CONFIG_STORAGE_KEY);
}

let dbInstance = null;

export function getSyncedDb() {
  const { config } = getSavedFirebaseConfig();
  if (!config) return null;
  if (dbInstance) return dbInstance;

  const app = getApps().length ? getApps()[0] : initializeApp(config);
  const db = getFirestore(app);
  enableIndexedDbPersistence(db).catch(() => {});
  dbInstance = db;
  return db;
}
