import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Home,
  MessageCircle,
  Radio,
  MapPin,
  Bell,
  Users,
  Plus,
  Trash2,
  Edit3,
  Send,
  Paperclip,
  Mic,
  Volume2,
  VolumeX,
  RefreshCw,
  Navigation,
  Clock,
  CloudSun,
  ShieldCheck,
  Check,
  X,
  LogOut,
  Camera,
  Crosshair,
  Download,
  Share,
  Cloud,
  CloudOff,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import {
  clearSupabaseConfig,
  deleteFamilyDoc,
  FAMILY_ID,
  getSavedSupabaseConfig,
  listAllFamilyDocs,
  saveSupabaseConfig,
  sanitizeSupabaseKey,
  sanitizeSupabaseUrl,
  subscribeFamilyRealtime,
  upsertFamilyDoc,
} from './supabaseSync';

const DEFAULT_TOPICS = [
  { id: 'tasks', title: 'משימות בית', color: 'from-blue-600 to-indigo-700', emoji: '🧹' },
  { id: 'groceries', title: 'קניות לסופר', color: 'from-emerald-600 to-teal-700', emoji: '🛒' },
  { id: 'bills', title: 'חשבונות ותשלומים', color: 'from-amber-600 to-orange-700', emoji: '💳' },
  { id: 'calendar', title: 'לוח זמנים ואירועים', color: 'from-purple-600 to-fuchsia-700', emoji: '📅' },
  { id: 'repairs', title: 'תחזוקה ותיקונים', color: 'from-rose-600 to-red-700', emoji: '🛠️' },
  { id: 'car', title: 'רכב ודלק', color: 'from-cyan-600 to-sky-700', emoji: '🚗' },
];

const DEFAULT_CENTER = { lat: 32.8275, lng: 35.0858, label: 'קריית ביאליק' };

const STORAGE_KEYS = {
  users: 'family_hub_users_v1',
  currentUserId: 'family_hub_current_user_v1',
  topics: 'family_hub_topics_v1',
  tasks: 'family_hub_tasks_v1',
  messages: 'family_hub_messages_v1',
  voiceNotes: 'family_hub_voice_notes_v1',
  notifications: 'family_hub_notifications_v1',
  locations: 'family_hub_locations_v1',
  installDismissed: 'family_hub_install_dismissed_v1',
};

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function weatherCodeToHebrew(code) {
  if (code === 0) return { text: 'בהיר', icon: '☀️' };
  if ([1, 2].includes(code)) return { text: 'מעונן חלקית', icon: '⛅' };
  if (code === 3) return { text: 'מעונן', icon: '☁️' };
  if ([45, 48].includes(code)) return { text: 'ערפל', icon: '🌫️' };
  if ([51, 53, 55, 61, 63, 65, 80, 81, 82].includes(code)) return { text: 'גשם', icon: '🌧️' };
  if ([95, 96, 99].includes(code)) return { text: 'סופת רעמים', icon: '⛈️' };
  return { text: 'משתנה', icon: '🌤️' };
}

function isIosSafari() {
  const ua = navigator.userAgent || '';
  const isIos = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isStandalone = window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
  return { isIos, isStandalone };
}

export default function App() {
  const [users, setUsers] = useState(() => loadJson(STORAGE_KEYS.users, []));
  const [currentUserId, setCurrentUserId] = useState(() => loadJson(STORAGE_KEYS.currentUserId, null));
  const [topics, setTopics] = useState(() => loadJson(STORAGE_KEYS.topics, DEFAULT_TOPICS));
  const [tasks, setTasks] = useState(() => loadJson(STORAGE_KEYS.tasks, []));
  const [messages, setMessages] = useState(() => loadJson(STORAGE_KEYS.messages, []));
  const [voiceNotes, setVoiceNotes] = useState(() => loadJson(STORAGE_KEYS.voiceNotes, []));
  const [notifications, setNotifications] = useState(() => loadJson(STORAGE_KEYS.notifications, []));
  const [locations, setLocations] = useState(() => loadJson(STORAGE_KEYS.locations, {}));

  // Sync / Supabase state
  const [syncVersion, setSyncVersion] = useState(0);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [syncConnected, setSyncConnected] = useState(false);
  const [cfgInput, setCfgInput] = useState(() => {
    const { config } = getSavedSupabaseConfig();
    return {
      url: config?.url || '',
      anonKey: config?.anonKey || '',
    };
  });
  const [syncError, setSyncError] = useState('');

  // Side chat drawer & DM target
  const [sideChatOpen, setSideChatOpen] = useState(true);
  const [chatTargetId, setChatTargetId] = useState('family'); // 'family' or userId

  // PWA Install Prompt state
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [showInstallModal, setShowInstallModal] = useState(false);
  const [installDismissed, setInstallDismissed] = useState(() => loadJson(STORAGE_KEYS.installDismissed, false));

  const [activeTab, setActiveTab] = useState('home');
  const [selectedTopicId, setSelectedTopicId] = useState(null);

  // Registration state
  const [regName, setRegName] = useState('');
  const [regPhoto, setRegPhoto] = useState('');

  // Topic modal state
  const [topicModalOpen, setTopicModalOpen] = useState(false);
  const [editingTopicId, setEditingTopicId] = useState(null);
  const [topicTitle, setTopicTitle] = useState('');
  const [topicEmoji, setTopicEmoji] = useState('📌');

  // Task form
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskAssignee, setNewTaskAssignee] = useState('');
  const [newTaskPriority, setNewTaskPriority] = useState('רגיל');

  // Chat form
  const [chatText, setChatText] = useState('');
  const [chatAttachment, setChatAttachment] = useState(null);

  // Clock & Weather
  const [now, setNow] = useState(() => new Date());
  const [weather, setWeather] = useState(null);
  const [weatherCoords, setWeatherCoords] = useState(DEFAULT_CENTER);
  const [weatherLoading, setWeatherLoading] = useState(false);

  // Walkie-Talkie state
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [autoPlayVoice, setAutoPlayVoice] = useState(true);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const recordTimerRef = useRef(null);
  const lastPlayedIdRef = useRef(null);
  const audioPlayerRef = useRef(null);

  // Map state
  const [sharingLocation, setSharingLocation] = useState(false);
  const [locationStatus, setLocationStatus] = useState('בבית');
  const [focusUserId, setFocusUserId] = useState(null);
  const [centerTrigger, setCenterTrigger] = useState(0);
  const watchIdRef = useRef(null);
  const lastLocationPushRef = useRef({ ts: 0, lat: null, lng: null });
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const markersLayerRef = useRef(null);
  const userMovedMapRef = useRef(false);

  const supabaseCfg = useMemo(() => getSavedSupabaseConfig().config, [syncVersion]);
  const hasConfig = Boolean(supabaseCfg?.url && supabaseCfg?.anonKey);
  const isOnlineSynced = hasConfig && syncConnected && !syncError;

  // Local cache persistence
  useEffect(() => saveJson(STORAGE_KEYS.users, users), [users]);
  useEffect(() => saveJson(STORAGE_KEYS.currentUserId, currentUserId), [currentUserId]);
  useEffect(() => saveJson(STORAGE_KEYS.topics, topics), [topics]);
  useEffect(() => saveJson(STORAGE_KEYS.tasks, tasks), [tasks]);
  useEffect(() => saveJson(STORAGE_KEYS.messages, messages), [messages]);
  useEffect(() => saveJson(STORAGE_KEYS.voiceNotes, voiceNotes), [voiceNotes]);
  useEffect(() => saveJson(STORAGE_KEYS.notifications, notifications), [notifications]);
  useEffect(() => saveJson(STORAGE_KEYS.locations, locations), [locations]);

  // PWA Install Prompt listener
  useEffect(() => {
    const { isStandalone } = isIosSafari();
    const handler = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
      if (!installDismissed && !isStandalone) {
        setShowInstallModal(true);
      }
    };
    window.addEventListener('beforeinstallprompt', handler);

    const { isIos } = isIosSafari();
    if (isIos && !isStandalone && !installDismissed) {
      setShowInstallModal(true);
    }

    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, [installDismissed]);

  const triggerInstallApp = async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      await deferredPrompt.userChoice.catch(() => {});
      setDeferredPrompt(null);
      setShowInstallModal(false);
      return;
    }
    setShowInstallModal(true);
  };

  const dismissInstallModal = () => {
    setShowInstallModal(false);
    setInstallDismissed(true);
    saveJson(STORAGE_KEYS.installDismissed, true);
  };

  // Supabase real-time sync (REST + Realtime WS + polling fallback)
  useEffect(() => {
    if (!hasConfig || !supabaseCfg) {
      setSyncConnected(false);
      return;
    }

    let cancelled = false;
    setSyncError('');

    const pullAll = async () => {
      try {
        const rows = await listAllFamilyDocs(supabaseCfg, FAMILY_ID);
        if (cancelled) return;

        const nextUsers = [];
        const nextTopics = [];
        const nextTasks = [];
        const nextMessages = [];
        const nextVoice = [];
        const nextAlerts = [];
        const nextLocations = {};

        for (const r of rows || []) {
          const payload = r?.payload && typeof r.payload === 'object' ? r.payload : {};
          const item = { id: r.id, ...payload };
          switch (r.collection) {
            case 'users':
              nextUsers.push(item);
              break;
            case 'topics':
              nextTopics.push(item);
              break;
            case 'tasks':
              nextTasks.push(item);
              break;
            case 'messages':
              nextMessages.push(item);
              break;
            case 'voiceNotes':
              nextVoice.push(item);
              break;
            case 'notifications':
              nextAlerts.push(item);
              break;
            case 'locations':
              nextLocations[payload.userId || r.id] = payload;
              break;
            default:
              break;
          }
        }

        nextTasks.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        nextMessages.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
        nextVoice.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        nextAlerts.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

        setUsers(nextUsers);
        if (nextTopics.length > 0) setTopics(nextTopics);
        setTasks(nextTasks);
        setMessages(nextMessages);
        setVoiceNotes(nextVoice);
        setNotifications(nextAlerts);
        setLocations(nextLocations);
        setSyncConnected(true);
        setSyncError('');
      } catch (err) {
        if (cancelled) return;
        setSyncConnected(false);
        setSyncError(err?.message || 'שגיאת חיבור ל-Supabase');
      }
    };

    pullAll();
    const unsubWs = subscribeFamilyRealtime(supabaseCfg, pullAll, FAMILY_ID);
    const pollId = setInterval(pullAll, 6000);

    return () => {
      cancelled = true;
      unsubWs?.();
      clearInterval(pollId);
    };
  }, [hasConfig, supabaseCfg]);

  const currentUser = useMemo(
    () => users.find((u) => u.id === currentUserId) || null,
    [users, currentUserId]
  );

  const pendingUsers = useMemo(() => users.filter((u) => u.status === 'pending'), [users]);
  const approvedUsers = useMemo(() => users.filter((u) => u.status === 'approved'), [users]);

  const filteredMessages = useMemo(() => {
    if (!currentUser) return [];
    if (chatTargetId === 'family') {
      return messages.filter((m) => !m.recipientId || m.recipientId === 'family');
    }
    return messages.filter(
      (m) =>
        (m.senderId === currentUser.id && m.recipientId === chatTargetId) ||
        (m.senderId === chatTargetId && m.recipientId === currentUser.id)
    );
  }, [messages, currentUser, chatTargetId]);

  // Live clock
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  // Fetch weather
  const fetchWeather = async (
    lat = weatherCoords.lat,
    lng = weatherCoords.lng,
    label = weatherCoords.label
  ) => {
    setWeatherLoading(true);
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min&timezone=auto`;
      const res = await fetch(url);
      const data = await res.json();
      setWeather({
        label,
        temp: Math.round(data.current?.temperature_2m ?? 0),
        humidity: data.current?.relative_humidity_2m ?? 0,
        wind: Math.round(data.current?.wind_speed_10m ?? 0),
        code: data.current?.weather_code ?? 0,
        max: Math.round(data.daily?.temperature_2m_max?.[0] ?? 0),
        min: Math.round(data.daily?.temperature_2m_min?.[0] ?? 0),
      });
    } catch {
      // ignore network error
    } finally {
      setWeatherLoading(false);
    }
  };

  useEffect(() => {
    fetchWeather(weatherCoords.lat, weatherCoords.lng, weatherCoords.label);
  }, [weatherCoords.lat, weatherCoords.lng]);

  const detectWeatherLocation = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setWeatherCoords({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          label: 'המיקום שלי',
        });
      },
      () => {}
    );
  };

  const pushNotification = async (text) => {
    const id = `n_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const entry = {
      id,
      text,
      time: new Date().toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }),
      createdAt: Date.now(),
      read: false,
    };
    setNotifications((prev) => [entry, ...prev].slice(0, 40));
    if (hasConfig && supabaseCfg) {
      await upsertFamilyDoc(supabaseCfg, 'notifications', id, entry, FAMILY_ID).catch(() => {});
    }
  };

  // Registration
  const handlePhotoUpload = (e, setter) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setter(String(reader.result || ''));
    reader.readAsDataURL(file);
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    const cleanName = regName.trim();
    if (!cleanName) return;

    const isFirstUser = users.length === 0;
    const id = `u_${Date.now()}`;
    const safePhoto = regPhoto && regPhoto.length > 350_000 ? '' : regPhoto || '';
    if (regPhoto && !safePhoto) {
      setSyncError('התמונה גדולה מדי לשמירה — נרשמת ללא תמונה, אפשר לעדכן אחר כך.');
    }

    const newUser = {
      id,
      name: cleanName,
      photo: safePhoto,
      role: isFirstUser ? 'admin' : 'member',
      status: isFirstUser ? 'approved' : 'pending',
      createdAt: Date.now(),
    };

    setUsers((prev) => (prev.some((u) => u.id === id) ? prev : [...prev, newUser]));
    setCurrentUserId(id);
    setRegName('');
    setRegPhoto('');

    if (hasConfig && supabaseCfg) {
      try {
        await upsertFamilyDoc(supabaseCfg, 'users', id, newUser, FAMILY_ID);
        if (isFirstUser && topics.length > 0) {
          for (const t of topics) {
            await upsertFamilyDoc(supabaseCfg, 'topics', t.id, t, FAMILY_ID).catch(() => {});
          }
        }
        setSyncError('');
        setSyncConnected(true);
      } catch (err) {
        setSyncError(err?.message || 'שגיאת שמירה ב-Supabase (נכנסת במצב מקומי)');
      }
    }

    if (!isFirstUser) {
      pushNotification(`בקשת הצטרפות חדשה: ${newUser.name}`);
    }
  };

  const approveUser = async (userId) => {
    const target = users.find((u) => u.id === userId);
    const updated = { ...target, status: 'approved' };
    setUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, status: 'approved' } : u)));
    if (hasConfig && supabaseCfg && target) {
      await upsertFamilyDoc(supabaseCfg, 'users', userId, updated, FAMILY_ID).catch(() => {});
    }
    if (target) pushNotification(`${target.name} אושר/ה כחבר/ת בית`);
  };

  const rejectUser = async (userId) => {
    setUsers((prev) => prev.filter((u) => u.id !== userId));
    if (hasConfig && supabaseCfg) {
      await deleteFamilyDoc(supabaseCfg, userId).catch(() => {});
    }
  };

  // Topics CRUD
  const openAddTopic = () => {
    setEditingTopicId(null);
    setTopicTitle('');
    setTopicEmoji('📌');
    setTopicModalOpen(true);
  };

  const openEditTopic = (topic) => {
    setEditingTopicId(topic.id);
    setTopicTitle(topic.title);
    setTopicEmoji(topic.emoji || '📌');
    setTopicModalOpen(true);
  };

  const saveTopic = async (e) => {
    e.preventDefault();
    if (!topicTitle.trim()) return;
    if (editingTopicId) {
      const updated = { title: topicTitle.trim(), emoji: topicEmoji };
      const existing = topics.find((t) => t.id === editingTopicId) || { id: editingTopicId };
      const merged = { ...existing, ...updated };
      setTopics((prev) => prev.map((t) => (t.id === editingTopicId ? merged : t)));
      if (hasConfig && supabaseCfg) {
        await upsertFamilyDoc(supabaseCfg, 'topics', editingTopicId, merged, FAMILY_ID).catch(() => {});
      }
    } else {
      const id = `t_${Date.now()}`;
      const nextTopic = {
        id,
        title: topicTitle.trim(),
        emoji: topicEmoji || '📌',
        color: 'from-slate-700 to-slate-800',
      };
      setTopics((prev) => [...prev, nextTopic]);
      if (hasConfig && supabaseCfg) {
        await upsertFamilyDoc(supabaseCfg, 'topics', id, nextTopic, FAMILY_ID).catch(() => {});
      }
    }
    setTopicModalOpen(false);
  };

  const deleteTopic = async (id) => {
    setTopics((prev) => prev.filter((t) => t.id !== id));
    if (hasConfig && supabaseCfg) {
      await deleteFamilyDoc(supabaseCfg, id).catch(() => {});
    }
    if (selectedTopicId === id) setSelectedTopicId(null);
  };

  // Tasks
  const addTask = async (e) => {
    e.preventDefault();
    if (!newTaskTitle.trim() || !selectedTopicId) return;
    const id = `task_${Date.now()}`;
    const task = {
      id,
      topicId: selectedTopicId,
      title: newTaskTitle.trim(),
      assignee: newTaskAssignee || currentUser?.name || 'כולם',
      priority: newTaskPriority,
      done: false,
      createdBy: currentUser?.name || '',
      createdAt: Date.now(),
    };
    setTasks((prev) => [task, ...prev]);
    if (hasConfig && supabaseCfg) {
      await upsertFamilyDoc(supabaseCfg, 'tasks', id, task, FAMILY_ID).catch(() => {});
    }
    setNewTaskTitle('');
    pushNotification(`משימה חדשה: ${task.title}`);
  };

  const toggleTask = async (task) => {
    const updatedTask = { ...task, done: !task.done };
    setTasks((prev) => prev.map((t) => (t.id === task.id ? updatedTask : t)));
    if (hasConfig && supabaseCfg) {
      await upsertFamilyDoc(supabaseCfg, 'tasks', task.id, updatedTask, FAMILY_ID).catch(() => {});
    }
  };

  const deleteTask = async (id) => {
    setTasks((prev) => prev.filter((t) => t.id !== id));
    if (hasConfig && supabaseCfg) {
      await deleteFamilyDoc(supabaseCfg, id).catch(() => {});
    }
  };

  // Chat (family or 1-on-1 DM)
  const handleChatAttachment = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setChatAttachment({
        name: file.name,
        type: file.type,
        dataUrl: String(reader.result || ''),
      });
    };
    reader.readAsDataURL(file);
  };

  const sendMessage = async (e) => {
    e.preventDefault();
    if (!chatText.trim() && !chatAttachment) return;
    const id = `m_${Date.now()}`;
    const msg = {
      id,
      senderId: currentUser.id,
      senderName: currentUser.name,
      senderPhoto: currentUser.photo,
      recipientId: chatTargetId,
      text: chatText.trim(),
      attachment: chatAttachment,
      createdAt: Date.now(),
      time: new Date().toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }),
    };
    setMessages((prev) => [...prev, msg]);
    if (hasConfig && supabaseCfg) {
      await upsertFamilyDoc(supabaseCfg, 'messages', id, msg, FAMILY_ID).catch(() => {});
    }
    setChatText('');
    setChatAttachment(null);
  };

  // Walkie-Talkie
  const unlockAudioForSafari = () => {
    setAudioUnlocked(true);
    if (audioPlayerRef.current) {
      audioPlayerRef.current.pause();
      audioPlayerRef.current.currentTime = 0;
    }
  };

  const startRecording = async () => {
    if (isRecording) return;
    unlockAudioForSafari();
    if (audioPlayerRef.current) {
      audioPlayerRef.current.pause();
      audioPlayerRef.current.currentTime = 0;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((tr) => tr.stop());
        const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        const reader = new FileReader();
        reader.onload = async () => {
          const id = `v_${Date.now()}`;
          const note = {
            id,
            senderId: currentUser.id,
            senderName: currentUser.name,
            audioDataUrl: String(reader.result || ''),
            duration: recordSeconds || 1,
            createdAt: Date.now(),
            time: new Date().toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }),
          };
          lastPlayedIdRef.current = note.id;
          setVoiceNotes((prev) => [note, ...prev].slice(0, 30));
          if (hasConfig && supabaseCfg) {
            await upsertFamilyDoc(supabaseCfg, 'voiceNotes', id, note, FAMILY_ID).catch(() => {});
          }
          pushNotification(`שידור ווקי-טוקי מ-${currentUser.name}`);
        };
        reader.readAsDataURL(blob);
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setRecordSeconds(0);
      recordTimerRef.current = setInterval(() => setRecordSeconds((s) => s + 1), 1000);
    } catch {
      alert('לא ניתן לגשת למיקרופון. יש לאשר הרשאת מיקרופון בדפדפן.');
    }
  };

  const stopRecording = () => {
    if (recordTimerRef.current) clearInterval(recordTimerRef.current);
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  };

  useEffect(() => {
    if (!autoPlayVoice || !audioUnlocked || voiceNotes.length === 0) return;
    const latest = voiceNotes[0];
    if (latest.senderId === currentUser?.id) return;
    if (lastPlayedIdRef.current === latest.id) return;
    lastPlayedIdRef.current = latest.id;
    if (audioPlayerRef.current) {
      audioPlayerRef.current.src = latest.audioDataUrl;
      audioPlayerRef.current.play().catch(() => {});
    }
  }, [voiceNotes, autoPlayVoice, audioUnlocked, currentUser?.id]);

  // Location sharing with throttling
  const pushUserLocation = async (coords, force = false) => {
    if (!currentUser || currentUser.status !== 'approved') return;
    const nowTs = Date.now();
    const prev = lastLocationPushRef.current;
    const moved =
      prev.lat == null || prev.lng == null
        ? true
        : haversineMeters(prev.lat, prev.lng, coords.latitude, coords.longitude) >= 20;
    const elapsed = nowTs - prev.ts >= 10000;

    if (!force && !moved && !elapsed) return;

    lastLocationPushRef.current = { ts: nowTs, lat: coords.latitude, lng: coords.longitude };
    const locPayload = {
      lat: coords.latitude,
      lng: coords.longitude,
      status: locationStatus,
      updatedAt: nowTs,
    };
    setLocations((prevMap) => ({ ...prevMap, [currentUser.id]: locPayload }));
    if (hasConfig && supabaseCfg) {
      await upsertFamilyDoc(
        supabaseCfg,
        'locations',
        `loc_${currentUser.id}`,
        { ...locPayload, userId: currentUser.id },
        FAMILY_ID
      ).catch(() => {});
    }
  };

  useEffect(() => {
    if (!sharingLocation || !navigator.geolocation) {
      if (watchIdRef.current != null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      return;
    }
    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => pushUserLocation(pos.coords, false),
      () => {},
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 15000 }
    );
    return () => {
      if (watchIdRef.current != null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, [sharingLocation, locationStatus, currentUser?.id]);

  const updateLocationNow = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => pushUserLocation(pos.coords, true),
      () => alert('לא הצלחנו לקבל מיקום כרגע.')
    );
  };

  // Leaflet map
  useEffect(() => {
    if (activeTab !== 'map' || !mapContainerRef.current) return;

    const ensureLeaflet = () =>
      new Promise((resolve) => {
        if (window.L) return resolve(window.L);
        if (!document.getElementById('leaflet-css')) {
          const link = document.createElement('link');
          link.id = 'leaflet-css';
          link.rel = 'stylesheet';
          link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
          document.head.appendChild(link);
        }
        const existing = document.getElementById('leaflet-js');
        if (existing) {
          existing.addEventListener('load', () => resolve(window.L));
          return;
        }
        const script = document.createElement('script');
        script.id = 'leaflet-js';
        script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
        script.onload = () => resolve(window.L);
        document.body.appendChild(script);
      });

    let cancelled = false;
    ensureLeaflet().then((L) => {
      if (cancelled || !mapContainerRef.current) return;

      if (!mapInstanceRef.current) {
        const map = L.map(mapContainerRef.current).setView([DEFAULT_CENTER.lat, DEFAULT_CENTER.lng], 13);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '&copy; OpenStreetMap',
        }).addTo(map);
        map.on('dragstart zoomstart', () => {
          userMovedMapRef.current = true;
        });
        markersLayerRef.current = L.layerGroup().addTo(map);
        mapInstanceRef.current = map;
      }

      const map = mapInstanceRef.current;
      const layer = markersLayerRef.current;
      layer.clearLayers();
      setTimeout(() => map.invalidateSize(), 120);

      const bounds = [];
      approvedUsers.forEach((u) => {
        const loc = locations[u.id];
        if (!loc) return;
        const isFresh = Date.now() - loc.updatedAt < 5 * 60 * 1000;
        const borderColor = isFresh ? '#10b981' : '#f59e0b';
        const iconHtml = `
          <div style="width:44px;height:44px;border-radius:9999px;border:3px solid ${borderColor};overflow:hidden;background:#0f172a;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700;box-shadow:0 4px 12px rgba(0,0,0,.4)">
            ${
              u.photo
                ? `<img src="${escapeHtml(u.photo)}" style="width:100%;height:100%;object-fit:cover" />`
                : escapeHtml(u.name.slice(0, 2))
            }
          </div>`;
        const marker = L.marker([loc.lat, loc.lng], {
          icon: L.divIcon({ html: iconHtml, className: '', iconSize: [44, 44], iconAnchor: [22, 22] }),
        }).addTo(layer);

        marker.bindPopup(
          `<div dir="rtl" style="font-family:sans-serif"><strong>${escapeHtml(u.name)}</strong><br/>סטטוס: ${escapeHtml(loc.status || 'פעיל')}</div>`
        );
        bounds.push([loc.lat, loc.lng]);

        if (focusUserId === u.id) {
          map.setView([loc.lat, loc.lng], 16);
          marker.openPopup();
        }
      });

      if (!focusUserId && bounds.length > 0 && (!userMovedMapRef.current || centerTrigger > 0)) {
        if (bounds.length === 1) {
          map.setView(bounds[0], 15);
        } else {
          map.fitBounds(bounds, { padding: [40, 40] });
        }
        userMovedMapRef.current = false;
      }
    });

    return () => {
      cancelled = true;
    };
  }, [activeTab, approvedUsers, locations, focusUserId, centerTrigger]);

  const handleSaveSupabaseConfig = (e) => {
    e.preventDefault();
    const cleanUrl = sanitizeSupabaseUrl(cfgInput.url);
    const cleanKey = sanitizeSupabaseKey(cfgInput.anonKey);
    if (!cleanUrl || !cleanKey) {
      setSyncError('יש להזין URL ו-Anon Key תקינים של Supabase.');
      return;
    }
    setCfgInput({ url: cleanUrl, anonKey: cleanKey });
    saveSupabaseConfig({ url: cleanUrl, anonKey: cleanKey });
    setSyncError('');
    setSyncVersion((v) => v + 1);
    setSyncModalOpen(false);
  };

  const handleDisconnectSupabase = () => {
    clearSupabaseConfig();
    setSyncConnected(false);
    setSyncVersion((v) => v + 1);
    setSyncModalOpen(false);
  };

  function renderInstallModal() {
    if (!showInstallModal) return null;
    const { isIos } = isIosSafari();
    return (
      <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
        <div className="w-full max-w-sm bg-slate-900 border border-slate-700 rounded-3xl p-5 space-y-4 text-right">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-lg flex items-center gap-2">
              <Download className="w-5 h-5 text-emerald-400" /> התקנת אייקון בפלאפון
            </h3>
            <button onClick={dismissInstallModal} className="p-1 text-slate-400 hover:text-white">
              <X className="w-5 h-5" />
            </button>
          </div>

          {deferredPrompt ? (
            <p className="text-sm text-slate-300">
              לחץ על הכפתור למטה כדי להוסיף את <strong>הבית שלנו</strong> כאייקון למסך הבית.
            </p>
          ) : isIos ? (
            <ol className="text-sm text-slate-300 space-y-2 list-decimal pr-4">
              <li>
                לחץ על כפתור <strong>שיתוף</strong> (<Share className="inline w-4 h-4" />) ב-Safari.
              </li>
              <li>
                בחר <strong>הוספה למסך הבית</strong> (Add to Home Screen).
              </li>
              <li>לחץ <strong>הוסף</strong>.</li>
            </ol>
          ) : (
            <p className="text-sm text-slate-300">
              בתפריט הדפדפן (⋮) בחר <strong>התקן אפליקציה</strong> או <strong>הוספה למסך הבית</strong>.
            </p>
          )}

          <div className="flex gap-2 justify-end">
            <button onClick={dismissInstallModal} className="px-4 py-2 rounded-xl bg-slate-800 text-sm">
              אחר כך
            </button>
            {deferredPrompt && (
              <button
                onClick={triggerInstallApp}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-sm font-semibold"
              >
                התקן עכשיו
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  function renderSyncModal() {
    if (!syncModalOpen) return null;
    return (
      <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
        <form
          onSubmit={handleSaveSupabaseConfig}
          className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-3xl p-5 space-y-3 text-right"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-lg">הגדרת סנכרון Supabase</h3>
            <button type="button" onClick={() => setSyncModalOpen(false)} className="p-1 text-slate-400">
              <X className="w-5 h-5" />
            </button>
          </div>
          <p className="text-xs text-slate-400">
            הזן את כתובת ה-Supabase וה-Anon Key כדי שכל בני הבית יסונכרנו מול טבלת family_docs.
          </p>
          {syncError && <div className="text-xs text-rose-400">{syncError}</div>}
          {[
            ['url', 'Supabase URL (https://...)'],
            ['anonKey', 'Supabase Anon / Publishable Key'],
          ].map(([key, label]) => (
            <input
              key={key}
              type="text"
              value={cfgInput[key]}
              onChange={(e) => setCfgInput((prev) => ({ ...prev, [key]: e.target.value }))}
              placeholder={label}
              className="w-full rounded-xl bg-slate-800 border border-slate-700 px-3 py-2 text-xs"
            />
          ))}
          <div className="flex items-center justify-between pt-2">
            {hasConfig ? (
              <button
                type="button"
                onClick={handleDisconnectSupabase}
                className="px-3 py-2 rounded-xl bg-rose-600/20 text-rose-300 text-xs"
              >
                נתק סנכרון
              </button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <button type="button" onClick={() => setSyncModalOpen(false)} className="px-3 py-2 rounded-xl bg-slate-800 text-xs">
                ביטול
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-blue-600 text-xs font-semibold">
                שמור והפעל
              </button>
            </div>
          </div>
        </form>
      </div>
    );
  }

  // Registration Gate
  if (!currentUser) {
    return (
      <div dir="rtl" className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-4">
        <form
          onSubmit={handleRegister}
          className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-5 shadow-2xl"
        >
          <div className="text-center space-y-1">
            <div className="text-4xl">🏡</div>
            <h1 className="text-2xl font-bold">הבית שלנו — Family Hub</h1>
            <p className="text-sm text-slate-400">
              {users.length === 0
                ? 'הרשמה ראשונה — תוגדר אוטומטית כמנהל הבית'
                : 'הרשמה עם שם ותמונה — תמתין לאישור מנהל הבית'}
            </p>
          </div>

          <button
            type="button"
            onClick={triggerInstallApp}
            className="w-full py-2.5 px-4 rounded-2xl bg-emerald-600/20 border border-emerald-500/40 text-emerald-200 font-semibold text-sm flex items-center justify-center gap-2 hover:bg-emerald-600/30 transition"
          >
            <Download className="w-4 h-4" /> התקן אייקון של האפליקציה בפלאפון
          </button>

          <div className="flex flex-col items-center gap-3">
            <label className="relative cursor-pointer group">
              <div className="w-24 h-24 rounded-full bg-slate-800 border-2 border-dashed border-slate-600 flex items-center justify-center overflow-hidden">
                {regPhoto ? (
                  <img src={regPhoto} alt="תמונת פרופיל" className="w-full h-full object-cover" />
                ) : (
                  <Camera className="w-8 h-8 text-slate-400" />
                )}
              </div>
              <input type="file" accept="image/*" className="hidden" onChange={(e) => handlePhotoUpload(e, setRegPhoto)} />
            </label>
            <span className="text-xs text-slate-400">לחץ לבחירת תמונה</span>
          </div>

          <div>
            <label className="block text-sm text-slate-300 mb-1">שם מלא</label>
            <input
              type="text"
              required
              value={regName}
              onChange={(e) => setRegName(e.target.value)}
              placeholder="לדוגמה: דניאל"
              className="w-full rounded-xl bg-slate-800 border border-slate-700 px-4 py-3 text-white focus:outline-none focus:border-blue-500"
            />
          </div>

          <button
            type="submit"
            className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-500 font-semibold transition"
          >
            הירשם לכניסה
          </button>

          <button
            type="button"
            onClick={() => setSyncModalOpen(true)}
            className="w-full text-xs text-slate-400 hover:text-white flex items-center justify-center gap-1.5"
          >
            {isOnlineSynced ? (
              <Cloud className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <CloudOff className="w-3.5 h-3.5 text-amber-400" />
            )}
            {isOnlineSynced
              ? 'אונליין — מסונכרן Supabase'
              : syncError
              ? `שגיאת סנכרון: ${syncError}`
              : 'מצב מקומי — חבר Supabase לסנכרון בין מכשירים'}
          </button>
        </form>

        {renderInstallModal()}
        {renderSyncModal()}
      </div>
    );
  }

  if (currentUser.status !== 'approved') {
    return (
      <div dir="rtl" className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-3xl p-6 text-center space-y-4">
          <ShieldCheck className="w-12 h-12 text-amber-400 mx-auto" />
          <h2 className="text-xl font-bold">הבקשה ממתינה לאישור</h2>
          <p className="text-sm text-slate-400">
            שלום {currentUser.name}, מנהל הבית צריך לאשר את החשבון שלך לפני הכניסה לאפליקציה.
          </p>
          <button
            onClick={() => setCurrentUserId(null)}
            className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-sm"
          >
            החלף משתמש
          </button>
        </div>
      </div>
    );
  }

  const weatherMeta = weather ? weatherCodeToHebrew(weather.code) : { text: 'טוען...', icon: '🌤️' };
  const activeSharingCount = Object.values(locations).filter(
    (loc) => loc && Date.now() - loc.updatedAt < 60 * 60 * 1000
  ).length;
  const selectedTopic = topics.find((t) => t.id === selectedTopicId);

  return (
    <div dir="rtl" className="min-h-screen bg-slate-950 text-white pb-24 lg:pb-6">
      <audio ref={audioPlayerRef} className="hidden" />

      {/* Header */}
      <header className="sticky top-0 z-30 bg-slate-900/95 backdrop-blur border-b border-slate-800 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-slate-800 overflow-hidden flex items-center justify-center border border-slate-700">
            {currentUser.photo ? (
              <img src={currentUser.photo} alt={currentUser.name} className="w-full h-full object-cover" />
            ) : (
              <span className="font-bold text-sm">{currentUser.name.slice(0, 2)}</span>
            )}
          </div>
          <div>
            <div className="font-bold text-sm flex items-center gap-1.5">
              {currentUser.name}
              {currentUser.role === 'admin' && (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300">מנהל</span>
              )}
            </div>
            <div className="text-[11px] flex items-center gap-1">
              {isOnlineSynced ? (
                <span className="text-emerald-400 flex items-center gap-1 font-semibold">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 inline-block" />
                  אונליין — מסונכרן
                </span>
              ) : (
                <button
                  onClick={() => setSyncModalOpen(true)}
                  className="text-amber-300 hover:underline flex items-center gap-1"
                >
                  <CloudOff className="w-3 h-3" />
                  {syncError ? `שגיאת סנכרון (${syncError})` : 'לא מחובר לענן — לחץ להגדרת Supabase'}
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setSideChatOpen((o) => !o)}
            className="hidden lg:flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-600/20 text-blue-300 hover:bg-blue-600/30 text-xs font-semibold"
            title="פתח/סגור צ'אט צד"
          >
            {sideChatOpen ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
            צ'אט צד
          </button>
          <button
            onClick={() => setShowInstallModal(true)}
            className="p-2 rounded-xl bg-emerald-600/20 text-emerald-300 hover:bg-emerald-600/30"
            title="התקן אייקון"
          >
            <Download className="w-5 h-5" />
          </button>
          <button
            onClick={() => setSyncModalOpen(true)}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700"
            title="הגדרות סנכרון"
          >
            <Settings className="w-5 h-5" />
          </button>
          <button
            onClick={() => setActiveTab('alerts')}
            className="relative p-2 rounded-xl bg-slate-800 hover:bg-slate-700"
            aria-label="התראות"
          >
            <Bell className="w-5 h-5" />
            {notifications.filter((n) => !n.read).length > 0 && (
              <span className="absolute top-1 right-1 w-2.5 h-2.5 rounded-full bg-rose-500" />
            )}
          </button>
          <button
            onClick={() => setCurrentUserId(null)}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300"
            aria-label="התנתק"
          >
            <LogOut className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Main Layout with Optional Side Chat on Desktop */}
      <div className="max-w-7xl mx-auto p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <main className={`${sideChatOpen ? 'lg:col-span-8' : 'lg:col-span-12'} space-y-4`}>
          {/* Family Members Presence & Location Strip */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 flex items-center gap-2 overflow-x-auto">
            <span className="text-xs text-slate-400 shrink-0 font-semibold">בני הבית:</span>
            {approvedUsers.map((u) => {
              const loc = locations[u.id];
              const isFresh = loc && Date.now() - loc.updatedAt < 5 * 60 * 1000;
              return (
                <div
                  key={u.id}
                  className="flex items-center gap-1.5 bg-slate-800/90 border border-slate-700/70 rounded-xl px-2.5 py-1.5 shrink-0"
                >
                  <button
                    onClick={() => {
                      setFocusUserId(u.id);
                      setActiveTab('map');
                    }}
                    className="flex items-center gap-1.5 text-xs"
                    title="הצג מיקום על המפה"
                  >
                    <span
                      className={`w-2 h-2 rounded-full ${
                        loc ? (isFresh ? 'bg-emerald-400' : 'bg-amber-400') : 'bg-slate-500'
                      }`}
                    />
                    <span className="font-semibold">{u.name}</span>
                    {loc?.status && <span className="text-[10px] text-slate-400">({loc.status})</span>}
                  </button>
                  {u.id !== currentUser.id && (
                    <button
                      onClick={() => {
                        setChatTargetId(u.id);
                        setSideChatOpen(true);
                        if (window.innerWidth < 1024) setActiveTab('chat');
                      }}
                      className="text-[10px] px-1.5 py-0.5 rounded bg-blue-600/30 text-blue-200 hover:bg-blue-600/50"
                      title={`שיחה פרטית עם ${u.name}`}
                    >
                      צ'אט
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* HOME TAB */}
          {activeTab === 'home' && !selectedTopic && (
            <>
              {/* Clock & Weather */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex items-center justify-between">
                  <div>
                    <div className="text-xs text-slate-400 flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" /> שעון ותאריך
                    </div>
                    <div className="text-3xl font-extrabold tracking-tight mt-1">
                      {now.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                    </div>
                    <div className="text-xs text-slate-300 mt-1">
                      {now.toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
                    </div>
                  </div>
                  <div className="text-3xl">🕰️</div>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex items-center justify-between">
                  <div>
                    <div className="text-xs text-slate-400 flex items-center gap-1">
                      <CloudSun className="w-3.5 h-3.5" /> {weather?.label || DEFAULT_CENTER.label}
                    </div>
                    <div className="text-3xl font-extrabold mt-1">
                      {weatherLoading ? '...' : `${weather?.temp ?? '--'}°`}
                    </div>
                    <div className="text-xs text-slate-300 mt-1">
                      {weatherMeta.text} · מקס {weather?.max ?? '--'}° / מינ {weather?.min ?? '--'}°
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <span className="text-3xl">{weatherMeta.icon}</span>
                    <div className="flex gap-1">
                      <button
                        onClick={() => fetchWeather()}
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700"
                        title="רענן מזג אוויר"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={detectWeatherLocation}
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700"
                        title="זהה מיקום"
                      >
                        <Crosshair className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Quick Walkie-Talkie & Map Banners */}
              <div className="grid grid-cols-2 gap-3">
                <button
                  onClick={() => setActiveTab('walkie')}
                  className="bg-gradient-to-br from-rose-600/30 to-orange-600/20 border border-rose-500/40 rounded-2xl p-3.5 text-right flex items-center justify-between"
                >
                  <div>
                    <div className="font-bold text-sm">ווקי-טוקי חי</div>
                    <div className="text-xs text-slate-300">לחץ ודבר למשפחה</div>
                  </div>
                  <Radio className="w-6 h-6 text-rose-400" />
                </button>

                <button
                  onClick={() => setActiveTab('map')}
                  className="bg-gradient-to-br from-emerald-600/30 to-teal-600/20 border border-emerald-500/40 rounded-2xl p-3.5 text-right flex items-center justify-between"
                >
                  <div>
                    <div className="font-bold text-sm">מפת המשפחה</div>
                    <div className="text-xs text-slate-300">{activeSharingCount} משתפים מיקום</div>
                  </div>
                  <MapPin className="w-6 h-6 text-emerald-400" />
                </button>
              </div>

              {/* Topics Grid */}
              <div className="flex items-center justify-between pt-1">
                <h2 className="font-bold text-lg">נושאי הבית</h2>
                <button
                  onClick={openAddTopic}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-sm font-semibold"
                >
                  <Plus className="w-4 h-4" /> ריבוע חדש
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {topics.map((topic) => {
                  const count = tasks.filter((t) => t.topicId === topic.id && !t.done).length;
                  return (
                    <div
                      key={topic.id}
                      onClick={() => setSelectedTopicId(topic.id)}
                      className={`cursor-pointer rounded-2xl p-4 bg-gradient-to-br ${topic.color} shadow-lg flex flex-col justify-between min-h-[124px] relative group`}
                    >
                      <div className="flex items-start justify-between">
                        <span className="text-3xl">{topic.emoji}</span>
                        <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
                          <button
                            onClick={() => openEditTopic(topic)}
                            className="p-1.5 rounded-lg bg-black/25 hover:bg-black/40"
                            aria-label="ערוך"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => deleteTopic(topic.id)}
                            className="p-1.5 rounded-lg bg-black/25 hover:bg-black/40"
                            aria-label="מחק"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <div className="mt-3">
                        <div className="font-bold text-base">{topic.title}</div>
                        <div className="text-xs text-white/80">{count} משימות פתוחות</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {/* SELECTED TOPIC TASKS */}
          {activeTab === 'home' && selectedTopic && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <button
                  onClick={() => setSelectedTopicId(null)}
                  className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-sm"
                >
                  ← חזרה לדף הבית
                </button>
                <h2 className="font-bold text-lg">
                  {selectedTopic.emoji} {selectedTopic.title}
                </h2>
              </div>

              <form onSubmit={addTask} className="bg-slate-900 border border-slate-800 rounded-2xl p-3 flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={newTaskTitle}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
                  placeholder="הוסף משימה חדשה..."
                  className="flex-1 rounded-xl bg-slate-800 px-3 py-2 text-sm focus:outline-none"
                />
                <select
                  value={newTaskAssignee}
                  onChange={(e) => setNewTaskAssignee(e.target.value)}
                  className="rounded-xl bg-slate-800 px-3 py-2 text-sm"
                >
                  <option value="">כולם</option>
                  {approvedUsers.map((u) => (
                    <option key={u.id} value={u.name}>
                      {u.name}
                    </option>
                  ))}
                </select>
                <select
                  value={newTaskPriority}
                  onChange={(e) => setNewTaskPriority(e.target.value)}
                  className="rounded-xl bg-slate-800 px-3 py-2 text-sm"
                >
                  <option value="רגיל">רגיל</option>
                  <option value="דחוף">דחוף</option>
                </select>
                <button type="submit" className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-sm font-semibold">
                  הוסף
                </button>
              </form>

              <div className="space-y-2">
                {tasks
                  .filter((t) => t.topicId === selectedTopic.id)
                  .map((task) => (
                    <div
                      key={task.id}
                      className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 flex items-center justify-between gap-3"
                    >
                      <button onClick={() => toggleTask(task)} className="flex items-center gap-3 text-right flex-1">
                        <div
                          className={`w-6 h-6 rounded-lg border flex items-center justify-center ${
                            task.done ? 'bg-emerald-500 border-emerald-500 text-slate-950' : 'border-slate-600'
                          }`}
                        >
                          {task.done && <Check className="w-4 h-4" />}
                        </div>
                        <div>
                          <div className={`font-medium ${task.done ? 'line-through text-slate-500' : ''}`}>
                            {task.title}
                          </div>
                          <div className="text-xs text-slate-400">
                            אחראי: {task.assignee} · עדיפות: {task.priority}
                          </div>
                        </div>
                      </button>
                      <button onClick={() => deleteTask(task.id)} className="p-2 text-slate-400 hover:text-rose-400">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {/* CHAT TAB (Mobile / Full) */}
          {activeTab === 'chat' && renderChatPanel(false)}

          {/* WALKIE-TALKIE TAB */}
          {activeTab === 'walkie' && (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-5 text-center">
              <div className="flex items-center justify-between text-right">
                <div>
                  <h2 className="font-bold text-lg">ווקי-טוקי משפחתי</h2>
                  <p className="text-xs text-slate-400">לחץ והחזק כדי לשדר קול בזמן אמת</p>
                </div>
                <button
                  onClick={() => setAutoPlayVoice((v) => !v)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 text-xs"
                >
                  {autoPlayVoice ? <Volume2 className="w-4 h-4 text-emerald-400" /> : <VolumeX className="w-4 h-4" />}
                  {autoPlayVoice ? 'השמעה אוטומטית פעילה' : 'השמעה כבויה'}
                </button>
              </div>

              {!audioUnlocked && (
                <button
                  onClick={unlockAudioForSafari}
                  className="w-full py-2.5 rounded-xl bg-amber-500/20 border border-amber-500/40 text-amber-200 text-sm"
                >
                  אפשר שמע באייפון (Safari)
                </button>
              )}

              <div className="flex flex-col items-center gap-3 py-3">
                <button
                  onPointerDown={startRecording}
                  onPointerUp={stopRecording}
                  onPointerLeave={stopRecording}
                  className={`w-36 h-36 rounded-full flex flex-col items-center justify-center gap-2 transition select-none touch-none ${
                    isRecording
                      ? 'bg-rose-600 scale-105 shadow-[0_0_40px_rgba(225,29,72,0.6)]'
                      : 'bg-slate-800 hover:bg-slate-700 border-2 border-rose-500/50'
                  }`}
                >
                  <Mic className="w-10 h-10" />
                  <span className="text-sm font-bold">{isRecording ? `משדר ${recordSeconds}s` : 'לחץ ודבר'}</span>
                </button>
              </div>

              <div className="space-y-2 text-right">
                <div className="text-xs text-slate-400 font-semibold">שידורים אחרונים</div>
                {voiceNotes.map((vn) => (
                  <div key={vn.id} className="bg-slate-800 rounded-xl p-3 flex items-center justify-between gap-3">
                    <div className="text-xs">
                      <span className="font-bold">{vn.senderName}</span> · {vn.time} ({vn.duration}s)
                    </div>
                    <audio src={vn.audioDataUrl} controls className="h-8 max-w-[200px]" />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* MAP TAB */}
          {activeTab === 'map' && (
            <div className="space-y-4">
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={sharingLocation}
                      onChange={(e) => setSharingLocation(e.target.checked)}
                      className="w-4 h-4 accent-emerald-500"
                    />
                    <span className="font-semibold text-sm">שיתוף המיקום שלי בזמן אמת</span>
                  </label>

                  <div className="flex items-center gap-2">
                    <select
                      value={locationStatus}
                      onChange={(e) => setLocationStatus(e.target.value)}
                      className="rounded-xl bg-slate-800 px-3 py-1.5 text-xs"
                    >
                      <option value="בבית">בבית</option>
                      <option value="בעבודה">בעבודה</option>
                      <option value="בדרך">בדרך</option>
                      <option value="בקניות">בקניות</option>
                    </select>
                    <button
                      onClick={updateLocationNow}
                      className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold"
                    >
                      עדכן עכשיו
                    </button>
                  </div>
                </div>

                <div className="relative rounded-2xl overflow-hidden border border-slate-800">
                  <div ref={mapContainerRef} className="h-[360px] w-full bg-slate-950" />
                  <button
                    onClick={() => {
                      setFocusUserId(null);
                      userMovedMapRef.current = false;
                      setCenterTrigger((c) => c + 1);
                    }}
                    className="absolute top-3 left-3 z-[400] px-3 py-1.5 rounded-xl bg-slate-900/90 border border-slate-700 text-xs font-semibold shadow"
                  >
                    מרכז את כולם
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                {approvedUsers.map((u) => {
                  const loc = locations[u.id];
                  const isFresh = loc && Date.now() - loc.updatedAt < 5 * 60 * 1000;
                  return (
                    <div
                      key={u.id}
                      className="bg-slate-900 border border-slate-800 rounded-2xl p-3 flex items-center justify-between gap-2"
                    >
                      <button
                        onClick={() => setFocusUserId(u.id)}
                        className="flex items-center gap-3 text-right flex-1"
                      >
                        <span
                          className={`w-2.5 h-2.5 rounded-full ${
                            loc ? (isFresh ? 'bg-emerald-400' : 'bg-amber-400') : 'bg-slate-600'
                          }`}
                        />
                        <div>
                          <div className="font-semibold text-sm">{u.name}</div>
                          <div className="text-xs text-slate-400">
                            {loc
                              ? `${loc.status || 'פעיל'} · עודכן ${new Date(loc.updatedAt).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })}`
                              : 'לא משתף מיקום'}
                          </div>
                        </div>
                      </button>
                      {loc && (
                        <div className="flex gap-1.5">
                          <a
                            href={`https://waze.com/ul?ll=${loc.lat},${loc.lng}&navigate=yes`}
                            target="_blank"
                            rel="noreferrer"
                            className="px-2.5 py-1.5 rounded-xl bg-sky-600/20 text-sky-300 text-xs flex items-center gap-1"
                          >
                            <Navigation className="w-3.5 h-3.5" /> Waze
                          </a>
                          <a
                            href={`https://www.google.com/maps/search/?api=1&query=${loc.lat},${loc.lng}`}
                            target="_blank"
                            rel="noreferrer"
                            className="px-2.5 py-1.5 rounded-xl bg-emerald-600/20 text-emerald-300 text-xs"
                          >
                            Maps
                          </a>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* USERS TAB */}
          {activeTab === 'users' && (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-4">
              <h2 className="font-bold text-lg">חברי הבית ואישור משתמשים</h2>

              {currentUser.role === 'admin' && pendingUsers.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-amber-300">ממתינים לאישור ({pendingUsers.length})</div>
                  {pendingUsers.map((u) => (
                    <div key={u.id} className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3 flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-full bg-slate-800 overflow-hidden flex items-center justify-center">
                          {u.photo ? <img src={u.photo} alt={u.name} className="w-full h-full object-cover" /> : u.name.slice(0, 2)}
                        </div>
                        <span className="font-semibold text-sm">{u.name}</span>
                      </div>
                      <div className="flex gap-2">
                        <button onClick={() => approveUser(u.id)} className="px-3 py-1 rounded-lg bg-emerald-600 text-xs font-semibold">
                          אשר
                        </button>
                        <button onClick={() => rejectUser(u.id)} className="px-3 py-1 rounded-lg bg-rose-600 text-xs font-semibold">
                          דחה
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-2">
                {approvedUsers.map((u) => (
                  <div key={u.id} className="bg-slate-800/70 rounded-xl p-3 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-slate-700 overflow-hidden flex items-center justify-center">
                        {u.photo ? <img src={u.photo} alt={u.name} className="w-full h-full object-cover" /> : u.name.slice(0, 2)}
                      </div>
                      <div>
                        <div className="font-semibold text-sm">{u.name}</div>
                        <div className="text-xs text-slate-400">{u.role === 'admin' ? 'מנהל הבית' : 'חבר בית'}</div>
                      </div>
                    </div>
                    {u.id !== currentUser.id && (
                      <button
                        onClick={() => {
                          setChatTargetId(u.id);
                          setSideChatOpen(true);
                          if (window.innerWidth < 1024) setActiveTab('chat');
                        }}
                        className="px-3 py-1.5 rounded-xl bg-blue-600/20 text-blue-300 text-xs font-semibold"
                      >
                        דבר בפרטי
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ALERTS TAB */}
          {activeTab === 'alerts' && (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-lg">התראות ועדכונים</h2>
                <button
                  onClick={() => setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))}
                  className="text-xs text-blue-400"
                >
                  סמן הכל כנקרא
                </button>
              </div>
              {notifications.length === 0 ? (
                <div className="text-sm text-slate-400">אין התראות חדשות.</div>
              ) : (
                notifications.map((n) => (
                  <div key={n.id} className={`rounded-xl p-3 text-sm ${n.read ? 'bg-slate-800/50 text-slate-400' : 'bg-slate-800 text-white'}`}>
                    <div>{n.text}</div>
                    <div className="text-[11px] text-slate-500 mt-1">{n.time}</div>
                  </div>
                ))
              )}
            </div>
          )}
        </main>

        {/* Desktop Side Chat Panel (Family + 1-on-1 DMs) */}
        {sideChatOpen && (
          <aside className="hidden lg:block lg:col-span-4 sticky top-20">
            {renderChatPanel(true)}
          </aside>
        )}
      </div>

      {renderInstallModal()}
      {renderSyncModal()}

      {/* Topic Modal */}
      {topicModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form onSubmit={saveTopic} className="w-full max-w-sm bg-slate-900 border border-slate-700 rounded-2xl p-5 space-y-4">
            <h3 className="font-bold text-lg">{editingTopicId ? 'עריכת ריבוע נושא' : 'ריבוע נושא חדש'}</h3>
            <div className="flex gap-2">
              <input
                type="text"
                value={topicEmoji}
                onChange={(e) => setTopicEmoji(e.target.value)}
                className="w-16 text-center rounded-xl bg-slate-800 px-2 py-2.5 text-xl"
              />
              <input
                type="text"
                required
                value={topicTitle}
                onChange={(e) => setTopicTitle(e.target.value)}
                placeholder="שם הנושא..."
                className="flex-1 rounded-xl bg-slate-800 px-3 py-2.5 text-sm"
              />
            </div>
            <div className="flex gap-2 justify-end">
              <button type="button" onClick={() => setTopicModalOpen(false)} className="px-4 py-2 rounded-xl bg-slate-800 text-sm">
                ביטול
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-blue-600 text-sm font-semibold">
                שמור
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Bottom Navigation (Mobile / Tablet) */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-slate-900/95 backdrop-blur border-t border-slate-800 px-2 py-1.5">
        <div className="max-w-3xl mx-auto grid grid-cols-5 gap-1">
          {[
            { id: 'home', label: 'בית', icon: Home },
            { id: 'chat', label: "צ'אט", icon: MessageCircle },
            { id: 'walkie', label: 'ווקי-טוקי', icon: Radio },
            { id: 'map', label: 'מפה', icon: MapPin },
            { id: 'users', label: 'משפחה', icon: Users },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => {
                  setActiveTab(tab.id);
                  if (tab.id === 'home') setSelectedTopicId(null);
                }}
                className={`flex flex-col items-center py-1.5 rounded-xl text-[11px] font-medium ${
                  active ? 'bg-blue-600/20 text-blue-400' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Icon className="w-5 h-5 mb-0.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );

  function renderChatPanel(isSide) {
    const targetUser = approvedUsers.find((u) => u.id === chatTargetId);
    return (
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-bold text-base">
            {chatTargetId === 'family' ? "צ'אט משפחתי" : `שיחה עם ${targetUser?.name || 'חבר בית'}`}
          </h2>
          {isSide && (
            <button onClick={() => setSideChatOpen(false)} className="text-slate-400 hover:text-white">
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Target selector: Family or 1-on-1 */}
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setChatTargetId('family')}
            className={`px-3 py-1 rounded-xl text-xs font-semibold shrink-0 ${
              chatTargetId === 'family' ? 'bg-blue-600 text-white' : 'bg-slate-800 text-slate-300'
            }`}
          >
            כל המשפחה
          </button>
          {approvedUsers
            .filter((u) => u.id !== currentUser.id)
            .map((u) => (
              <button
                key={u.id}
                type="button"
                onClick={() => setChatTargetId(u.id)}
                className={`px-3 py-1 rounded-xl text-xs font-semibold shrink-0 ${
                  chatTargetId === u.id ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300'
                }`}
              >
                {u.name}
              </button>
            ))}
        </div>

        <div className={`space-y-2.5 overflow-y-auto pr-1 ${isSide ? 'h-[58vh]' : 'max-h-[55vh]'}`}>
          {filteredMessages.length === 0 ? (
            <div className="text-xs text-slate-400 text-center py-8">אין הודעות בשיחה הזו עדיין.</div>
          ) : (
            filteredMessages.map((m) => {
              const mine = m.senderId === currentUser.id;
              return (
                <div key={m.id} className={`flex flex-col ${mine ? 'items-start' : 'items-end'}`}>
                  <div className={`max-w-[85%] rounded-2xl p-2.5 ${mine ? 'bg-blue-600' : 'bg-slate-800'}`}>
                    <div className="text-[10px] opacity-75 mb-0.5">
                      {m.senderName} · {m.time}
                    </div>
                    {m.text && <div className="text-xs sm:text-sm whitespace-pre-wrap">{m.text}</div>}
                    {m.attachment && (
                      <div className="mt-1.5">
                        {m.attachment.type.startsWith('image/') && (
                          <img src={m.attachment.dataUrl} alt={m.attachment.name} className="rounded-xl max-h-48" />
                        )}
                        {m.attachment.type.startsWith('video/') && (
                          <video src={m.attachment.dataUrl} controls className="rounded-xl max-h-48" />
                        )}
                        {!m.attachment.type.startsWith('image/') && !m.attachment.type.startsWith('video/') && (
                          <a
                            href={m.attachment.dataUrl}
                            download={m.attachment.name}
                            className="inline-block text-xs underline bg-black/20 px-2.5 py-1.5 rounded-lg"
                          >
                            📎 {m.attachment.name}
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {chatAttachment && (
          <div className="flex items-center justify-between bg-slate-800 px-3 py-1.5 rounded-xl text-xs">
            <span className="truncate">קובץ: {chatAttachment.name}</span>
            <button onClick={() => setChatAttachment(null)}>
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <form onSubmit={sendMessage} className="flex items-center gap-1.5">
          <label className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 cursor-pointer">
            <Paperclip className="w-4 h-4" />
            <input type="file" className="hidden" onChange={handleChatAttachment} />
          </label>
          <input
            type="text"
            value={chatText}
            onChange={(e) => setChatText(e.target.value)}
            placeholder={chatTargetId === 'family' ? 'כתוב למשפחה...' : `כתוב ל-${targetUser?.name || ''}...`}
            className="flex-1 rounded-xl bg-slate-800 px-3 py-2 text-xs sm:text-sm focus:outline-none"
          />
          <button type="submit" className="p-2 rounded-xl bg-blue-600 hover:bg-blue-500">
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    );
  }
}
