// Offline-First Supabase Auth & PostgREST Sync Engine (Zero CDN dependency)
import { APP_CONFIG } from './config.js';
import { store } from './store.js';

const SESSION_KEY = 'rutinku_supabase_session_v1';

class SupabaseOfflineSync {
  constructor() {
    this.statusListeners = new Set();
    this.syncTimer = null;
    this.isSyncing = false;
    this.lastError = null;
    this.config = this.loadConfig();
    this.session = this.loadSession();
    this.lastAutoSyncAt = 0;
  }

  init() {
    const maybeAutoSync = () => {
      if (!navigator.onLine || !this.isReady() || this.isSyncing) return;
      if (Date.now() - this.lastAutoSyncAt < 15000) return;
      this.lastAutoSyncAt = Date.now();
      this.syncNow();
    };

    window.addEventListener('online', () => {
      this.notifyStatus();
      if (this.isReady()) {
        this.lastAutoSyncAt = Date.now();
        this.syncNow();
      }
    });
    window.addEventListener('offline', () => {
      this.notifyStatus();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        maybeAutoSync();
      }
    });
    window.addEventListener('focus', () => {
      maybeAutoSync();
    });

    if (navigator.onLine && this.isReady()) {
      this.lastAutoSyncAt = Date.now();
      this.syncNow();
    } else {
      this.notifyStatus();
    }
  }

  onStatusChange(fn) {
    this.statusListeners.add(fn);
    return () => this.statusListeners.delete(fn);
  }

  notifyStatus() {
    const st = this.getStatus();
    this.statusListeners.forEach((fn) => fn(st));
  }

  loadConfig() {
    try {
      const raw = localStorage.getItem(APP_CONFIG.supabaseConfigKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          url: this.normalizeUrl(parsed.url || ''),
          anonKey: (parsed.anonKey || '').trim(),
        };
      }
    } catch {}
    return {
      url: this.normalizeUrl(APP_CONFIG.defaultSupabaseUrl || ''),
      anonKey: (APP_CONFIG.defaultSupabaseAnonKey || '').trim(),
    };
  }

  normalizeUrl(rawUrl) {
    let url = (rawUrl || '').trim().replace(/\/+$/, '');
    if (!url) return '';
    if (!/^https?:\/\//i.test(url)) {
      url = `https://${url}`;
    }
    try {
      const parsed = new URL(url);
      // If user pasted Data API URL like https://xxx.supabase.co/rest/v1, keep only the project origin
      if (parsed.hostname.endsWith('.supabase.co') || parsed.hostname.endsWith('.supabase.in')) {
        return parsed.origin;
      }
      return url.replace(/\/(rest|auth)\/v1.*$/i, '');
    } catch {
      return url;
    }
  }

  validateConfig() {
    if (!this.isConfigured()) {
      throw new Error('Isi Supabase Project URL dan Anon/Publishable Key terlebih dahulu.');
    }
    if (this.config.url.includes('supabase.com/dashboard')) {
      throw new Error('Project URL salah: gunakan URL dari Project Settings → Data API (berakhiran .supabase.co), bukan URL dashboard.');
    }
    if (!/^https:\/\/[^/\s]+/i.test(this.config.url)) {
      throw new Error('Format Project URL tidak valid. Contoh: https://xxxx.supabase.co');
    }
    if (this.config.anonKey.startsWith('sb_secret_')) {
      throw new Error('Jangan gunakan Secret key di aplikasi. Gunakan Publishable key atau anon public key.');
    }
  }

  saveConfig(url, anonKey, { silent = false } = {}) {
    this.config = {
      url: this.normalizeUrl(url),
      anonKey: (anonKey || '').trim(),
    };
    try {
      localStorage.setItem(APP_CONFIG.supabaseConfigKey, JSON.stringify(this.config));
    } catch {}
    this.lastError = null;
    if (!silent) {
      this.notifyStatus();
    }
  }

  getConfig() {
    return { ...this.config };
  }

  loadSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  saveSession(session) {
    this.session = session;
    try {
      if (session) {
        localStorage.setItem(SESSION_KEY, JSON.stringify(session));
      } else {
        localStorage.removeItem(SESSION_KEY);
      }
    } catch {}
    this.notifyStatus();
  }

  getSession() {
    return this.session;
  }

  isConfigured() {
    return Boolean(this.config.url && this.config.anonKey);
  }

  isReady() {
    return this.isConfigured() && Boolean(this.session?.accessToken && this.session?.userId);
  }

  getStatus() {
    const pending = store.state.outbox.length;

    if (!this.isConfigured()) {
      return {
        code: 'local',
        shortLabel: 'Lokal',
        detail: 'Data tersimpan offline di perangkat ini (Supabase belum diatur).',
      };
    }
    if (!this.session) {
      return {
        code: 'local',
        shortLabel: 'Belum Masuk',
        detail: 'Konfigurasi Supabase tersimpan. Masuk untuk mulai sinkronisasi cloud.',
      };
    }
    if (!navigator.onLine) {
      return {
        code: 'offline',
        shortLabel: pending > 0 ? `Offline (${pending})` : 'Offline',
        detail: pending > 0
          ? `${pending} perubahan antre dan akan otomatis tersinkron saat online.`
          : 'Sedang offline. Perubahan tetap aman tersimpan di perangkat.',
      };
    }
    if (this.isSyncing) {
      return {
        code: 'syncing',
        shortLabel: 'Sinkron...',
        detail: 'Menyinkronkan data habit dengan Supabase...',
      };
    }
    if (this.lastError) {
      return {
        code: 'error',
        shortLabel: 'Perlu Cek',
        detail: this.lastError,
      };
    }
    if (pending > 0) {
      return {
        code: 'pending',
        shortLabel: `Antre (${pending})`,
        detail: `${pending} perubahan menunggu sinkronisasi.`,
      };
    }
    return {
      code: 'synced',
      shortLabel: 'Tersinkron',
      detail: 'Semua habit & progres sudah tersinkron dengan Supabase.',
    };
  }

  formatAuthError(rawMessage, status) {
    const msg = String(rawMessage || '');
    const lower = msg.toLowerCase();
    if (lower.includes('invalid login credentials')) {
      return 'Email atau kata sandi salah. Jika belum punya akun, klik "Daftar Baru".';
    }
    if (lower.includes('email not confirmed')) {
      return 'Email belum dikonfirmasi. Buka link konfirmasi di kotak masuk/spam emailmu, atau matikan "Confirm email" di Supabase Dashboard.';
    }
    if (lower.includes('invalid api key') || lower.includes('no api key')) {
      return 'Anon/Publishable Key tidak valid. Periksa kembali key dari Project Settings → API Keys.';
    }
    if (lower.includes('user already registered')) {
      return 'Email ini sudah terdaftar. Silakan klik "Masuk".';
    }
    if (lower.includes('password should be at least')) {
      return 'Kata sandi terlalu pendek (minimal 6 karakter).';
    }
    if (lower.includes('rate limit') || status === 429) {
      return 'Terlalu banyak percobaan dalam waktu singkat. Tunggu beberapa menit lalu coba lagi.';
    }
    if (lower.includes('failed to fetch') || lower.includes('networkerror')) {
      return 'Gagal terhubung ke server Supabase. Pastikan Project URL benar (https://xxxx.supabase.co) dan koneksi internet aktif.';
    }
    return msg || `Gagal autentikasi (HTTP ${status})`;
  }

  async authRequest(path, body) {
    this.validateConfig();
    const headers = {
      'Content-Type': 'application/json',
      apikey: this.config.anonKey,
    };
    if (this.config.anonKey.startsWith('eyJ')) {
      headers.Authorization = `Bearer ${this.config.anonKey}`;
    }

    let res;
    try {
      res = await fetch(`${this.config.url}${path}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      });
    } catch (netErr) {
      throw new Error(this.formatAuthError(netErr?.message || 'Failed to fetch', 0));
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const raw = data.error_description || data.msg || data.message || data.error || '';
      throw new Error(this.formatAuthError(raw, res.status));
    }
    return data;
  }

  async signIn(email, password) {
    const data = await this.authRequest('/auth/v1/token?grant_type=password', { email, password });
    const session = {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresAt: Date.now() + ((data.expires_in || 3600) * 1000) - 30000,
      userId: data.user?.id,
      email: data.user?.email || email,
    };
    this.lastError = null;
    this.saveSession(session);
    // Only push local records if the user actually created/edited them (never push untouched default sample data)
    if (!store.state.isSampleData) {
      this.enqueueAllLocalRecords();
    }
    return { status: 'signed_in', session };
  }

  async signUp(email, password) {
    const data = await this.authRequest('/auth/v1/signup', { email, password });
    if (data.access_token && data.user?.id) {
      const session = {
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
        expiresAt: Date.now() + ((data.expires_in || 3600) * 1000) - 30000,
        userId: data.user.id,
        email: data.user.email || email,
      };
      this.lastError = null;
      this.saveSession(session);
      if (!store.state.isSampleData) {
        this.enqueueAllLocalRecords();
      }
      return { status: 'signed_in', session };
    }
    return {
      status: 'confirm_email',
      message: 'Pendaftaran berhasil! Cek kotak masuk/spam emailmu untuk konfirmasi, lalu klik "Masuk".',
    };
  }

  signOut() {
    this.lastError = null;
    this.saveSession(null);
  }

  enqueueAllLocalRecords() {
    for (const h of store.state.habits) {
      store.enqueue('habit', h.id, h);
    }
    for (const l of Object.values(store.state.logs)) {
      store.enqueue('habit_log', l.id, l);
    }
    for (const t of (store.state.tasks || [])) {
      store.enqueue('task', t.id, t);
    }
    store.enqueue('user_settings', 'settings', store.state.settings);
    store.save();
  }

  async ensureValidToken() {
    if (!this.session) throw new Error('Sesi belum aktif.');
    if (this.session.expiresAt && Date.now() < this.session.expiresAt) {
      return this.session.accessToken;
    }
    if (!this.session.refreshToken) {
      return this.session.accessToken;
    }
    const data = await this.authRequest('/auth/v1/token?grant_type=refresh_token', {
      refresh_token: this.session.refreshToken,
    });
    const refreshed = {
      ...this.session,
      accessToken: data.access_token,
      refreshToken: data.refresh_token || this.session.refreshToken,
      expiresAt: Date.now() + ((data.expires_in || 3600) * 1000) - 30000,
      userId: data.user?.id || this.session.userId,
    };
    this.saveSession(refreshed);
    return refreshed.accessToken;
  }

  async restRequest(path, { method = 'GET', body = null, prefer = null } = {}) {
    const token = await this.ensureValidToken();
    const headers = {
      apikey: this.config.anonKey,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };
    if (prefer) headers.Prefer = prefer;

    const res = await fetch(`${this.config.url}/rest/v1/${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });

    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(errBody.message || errBody.hint || `Supabase HTTP ${res.status}`);
    }
    if (res.status === 204) return null;
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }

  scheduleSync() {
    this.notifyStatus();
    if (!this.isReady() || !navigator.onLine) return;
    if (this.syncTimer) clearTimeout(this.syncTimer);
    this.syncTimer = setTimeout(() => {
      this.syncNow();
    }, 1500);
  }

  async syncNow({ forceFull = false } = {}) {
    if (!this.isReady()) {
      return { ok: false, message: 'Hubungkan Supabase & masuk akun terlebih dahulu.' };
    }
    if (!navigator.onLine) {
      this.notifyStatus();
      return { ok: false, message: 'Perangkat sedang offline. Perubahan disimpan dalam antrean lokal.' };
    }
    if (this.isSyncing) {
      return { ok: false, message: 'Sinkronisasi sedang berlangsung...' };
    }

    this.isSyncing = true;
    this.lastError = null;
    this.notifyStatus();

    try {
      const userId = this.session.userId;
      const isReplacingSample = Boolean(store.state.isSampleData);
      const previousSyncedAt = store.state.lastSyncedAt;
      const useDelta = !forceFull && !isReplacingSample && Boolean(previousSyncedAt);
      const outboxSnapshot = [...store.state.outbox];
      const syncedKeys = [];

      // 1. Push Habits first (only when local data is real user data, never untouched sample seed)
      const habitItems = isReplacingSample ? [] : outboxSnapshot.filter((i) => i.entity === 'habit');
      if (habitItems.length > 0) {
        const rows = habitItems.map((i) => ({
          id: i.payload.id,
          user_id: userId,
          name: i.payload.name,
          category: i.payload.category || 'Kesehatan',
          icon: i.payload.icon || 'sparkles',
          color: i.payload.color || '#10B981',
          frequency_days: i.payload.frequencyDays || [0, 1, 2, 3, 4, 5, 6],
          target_count: i.payload.targetCount || 1,
          unit: i.payload.unit || 'kali',
          reminder_time: i.payload.reminderTime || null,
          sort_order: i.payload.sortOrder || 0,
          archived: Boolean(i.payload.archived),
          created_at: i.payload.createdAt,
          updated_at: i.payload.updatedAt,
          deleted_at: i.payload.deletedAt || null,
        }));
        await this.restRequest('habits?on_conflict=id', {
          method: 'POST',
          body: rows,
          prefer: 'resolution=merge-duplicates,return=minimal',
        });
        habitItems.forEach((i) => syncedKeys.push(`${i.entity}:${i.id}`));
      }

      // 2. Push Habit Logs
      const logItems = isReplacingSample ? [] : outboxSnapshot.filter((i) => i.entity === 'habit_log');
      if (logItems.length > 0) {
        const rows = logItems.map((i) => ({
          id: i.payload.id,
          habit_id: i.payload.habitId,
          user_id: userId,
          log_date: i.payload.logDate,
          status: i.payload.status,
          value: i.payload.value || 0,
          note: i.payload.note || '',
          updated_at: i.payload.updatedAt,
          deleted_at: i.payload.deletedAt || null,
        }));
        await this.restRequest('habit_logs?on_conflict=habit_id,log_date', {
          method: 'POST',
          body: rows,
          prefer: 'resolution=merge-duplicates,return=minimal',
        });
        logItems.forEach((i) => syncedKeys.push(`${i.entity}:${i.id}`));
      }

      // 3. Push User Settings
      const settingsItems = outboxSnapshot.filter((i) => i.entity === 'user_settings');
      if (settingsItems.length > 0) {
        const latest = settingsItems[settingsItems.length - 1].payload;
        await this.restRequest('user_settings?on_conflict=user_id', {
          method: 'POST',
          body: [{
            user_id: userId,
            theme: latest.theme || 'zamrud',
            dark_mode: latest.darkMode || 'system',
            updated_at: latest.updatedAt,
          }],
          prefer: 'resolution=merge-duplicates,return=minimal',
        });
        settingsItems.forEach((i) => syncedKeys.push(`${i.entity}:${i.id}`));
      }

      // 4. Push Tasks & Events (graceful fallback if public.tasks table hasn't been migrated yet)
      let tasksTableReady = true;
      const taskItems = isReplacingSample ? [] : outboxSnapshot.filter((i) => i.entity === 'task');
      if (taskItems.length > 0) {
        const rows = taskItems.map((i) => ({
          id: i.payload.id,
          user_id: userId,
          kind: i.payload.kind === 'event' ? 'event' : 'task',
          title: i.payload.title,
          category: i.payload.category || 'Produktivitas',
          icon: i.payload.icon || 'check-square',
          color: i.payload.color || '#1D6FE2',
          due_date: i.payload.dueDate,
          start_time: i.payload.startTime || null,
          end_time: i.payload.endTime || null,
          location: i.payload.location || '',
          priority: i.payload.priority || 'normal',
          status: i.payload.status === 'done' ? 'done' : 'pending',
          subtasks: Array.isArray(i.payload.subtasks) ? i.payload.subtasks : [],
          note: i.payload.note || '',
          sort_order: i.payload.sortOrder || 0,
          completed_at: i.payload.completedAt || null,
          created_at: i.payload.createdAt,
          updated_at: i.payload.updatedAt,
          deleted_at: i.payload.deletedAt || null,
        }));
        try {
          await this.restRequest('tasks?on_conflict=id', {
            method: 'POST',
            body: rows,
            prefer: 'resolution=merge-duplicates,return=minimal',
          });
          taskItems.forEach((i) => syncedKeys.push(`${i.entity}:${i.id}`));
        } catch (taskErr) {
          const msg = String(taskErr?.message || '').toLowerCase();
          if (msg.includes('tasks') || msg.includes('404') || msg.includes('schema cache')) {
            tasksTableReady = false;
          } else {
            throw taskErr;
          }
        }
      }

      if (syncedKeys.length > 0) {
        store.clearOutboxItems(syncedKeys);
      }

      // 5. Pull remote state: incremental Delta Sync (updated_at >= lastSyncedAt - 10s) or full sync
      const deltaQuery = useDelta
        ? `&updated_at=gte.${encodeURIComponent(new Date(new Date(previousSyncedAt).getTime() - 10000).toISOString())}`
        : '';

      const [remoteHabits, remoteLogs, remoteSettings] = await Promise.all([
        this.restRequest(`habits?user_id=eq.${encodeURIComponent(userId)}&select=*${deltaQuery}`),
        this.restRequest(`habit_logs?user_id=eq.${encodeURIComponent(userId)}&select=*${deltaQuery}`),
        this.restRequest(`user_settings?user_id=eq.${encodeURIComponent(userId)}&select=*${deltaQuery}`),
      ]);

      let remoteTasks = [];
      if (tasksTableReady) {
        try {
          const pulled = await this.restRequest(`tasks?user_id=eq.${encodeURIComponent(userId)}&select=*${deltaQuery}`);
          if (Array.isArray(pulled)) remoteTasks = pulled;
        } catch {
          tasksTableReady = false;
        }
      }

      const remoteBundle = {
        habits: Array.isArray(remoteHabits) ? remoteHabits : [],
        logs: Array.isArray(remoteLogs) ? remoteLogs : [],
        tasks: remoteTasks,
        settings: Array.isArray(remoteSettings) && remoteSettings.length > 0 ? remoteSettings[0] : null,
      };

      if (isReplacingSample) {
        store.replaceWithRemoteData(remoteBundle);
      } else {
        store.mergeRemoteData(remoteBundle);
      }

      this.isSyncing = false;
      this.notifyStatus();
      return {
        ok: true,
        delta: useDelta,
        message: tasksTableReady
          ? (useDelta ? 'Delta sync Supabase berhasil.' : 'Sinkronisasi penuh Supabase berhasil.')
          : 'Habit tersinkron! Jalankan SQL tabel "tasks" di supabase/schema.sql agar Tugas & Event ikut tersinkron.',
      };
    } catch (err) {
      this.isSyncing = false;
      this.lastError = err.message || 'Gagal menyinkronkan.';
      this.notifyStatus();
      return { ok: false, message: `Gagal sinkron: ${this.lastError}` };
    }
  }
}

export const supabaseSync = new SupabaseOfflineSync();
