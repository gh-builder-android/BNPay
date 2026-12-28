import { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import AdminSecurityModal from './AdminSecurityModal';
import AdminProjectManagerModal from './AdminProjectManager';
import {
  LogsTab,
  ParserRulesTab,
  PaymentsTab,
  SettingsTab,
  type GatewaySettings,
  type LogItem,
  type ParserRule,
  type PaymentItem,
} from './AdminExtras';

interface DashboardStats {
  today_poisha: number;
  month_poisha: number;
  pending_count: number;
  review_count: number;
  devices_online: number;
  devices_total: number;
}

interface OrderItem {
  id: string;
  project_name: string;
  amount_poisha: number;
  method: string | null;
  status: string;
  trx_id: string | null;
}

interface ProjectItem {
  id: string;
  name: string;
  brand_name: string | null;
  logo_url: string | null;
  api_key_prefix: string;
  webhook_url: string | null;
  allowed_redirect_domains: string;
  default_redirect_url: string | null;
  bkash_enabled: number;
  nagad_enabled: number;
  enabled: number;
}

interface DeviceItem {
  id: string;
  name: string;
  key_prefix: string;
  online: boolean;
  revoked: number;
}

type TabKey = 'dash' | 'orders' | 'payments' | 'projects' | 'devices' | 'parser' | 'settings' | 'logs';

const formatTk = (poisha: number) => `৳${(poisha / 100).toFixed(2)}`;

export default function AdminPage() {
  const [authed, setAuthed] = useState(false);
  const [password, setPassword] = useState('');
  const [tempToken, setTempToken] = useState<string | null>(null);
  const [twoFaCode, setTwoFaCode] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);
  const [error, setError] = useState('');

  const [tab, setTab] = useState<TabKey>('dash');
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [payments, setPayments] = useState<PaymentItem[]>([]);
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [devices, setDevices] = useState<DeviceItem[]>([]);
  const [rules, setRules] = useState<ParserRule[]>([]);
  const [settings, setSettings] = useState<GatewaySettings | null>(null);
  const [webhookLogs, setWebhookLogs] = useState<LogItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<LogItem[]>([]);

  const [totpEnabled, setTotpEnabled] = useState(false);
  const [recoveryRemaining, setRecoveryRemaining] = useState(0);
  const [show2faModal, setShow2faModal] = useState(false);

  const [createdKey, setCreatedKey] = useState<string | null>(null);
  const [createdWebhookSecret, setCreatedWebhookSecret] = useState<string | null>(null);
  const [createdKeyNotice, setCreatedKeyNotice] = useState('');
  const [managingProject, setManagingProject] = useState<ProjectItem | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  const [prjName, setPrjName] = useState('');
  const [prjBrand, setPrjBrand] = useState('');
  const [prjLogo, setPrjLogo] = useState('');
  const [prjRedirect, setPrjRedirect] = useState('');
  const [prjDomains, setPrjDomains] = useState('');
  const [prjBkash, setPrjBkash] = useState(true);
  const [prjNagad, setPrjNagad] = useState(true);
  const [devName, setDevName] = useState('');

  const loadAll = useCallback(async () => {
    const res = await fetch('/admin/dashboard', { credentials: 'include' });
    if (res.status === 401) {
      setAuthed(false);
      return;
    }
    if (res.ok) {
      setAuthed(true);
      setStats((await res.json()) as DashboardStats);
      const [o, pay, p, d, r, s, wl, al, tfa] = await Promise.all([
        fetch('/admin/orders', { credentials: 'include' }).then((x) => x.json() as Promise<{ orders: OrderItem[] }>),
        fetch('/admin/payments', { credentials: 'include' }).then((x) => x.json() as Promise<{ payments: PaymentItem[] }>),
        fetch('/admin/projects', { credentials: 'include' }).then((x) => x.json() as Promise<{ projects: ProjectItem[] }>),
        fetch('/admin/devices', { credentials: 'include' }).then((x) => x.json() as Promise<{ devices: DeviceItem[] }>),
        fetch('/admin/parser-rules', { credentials: 'include' }).then((x) => x.json() as Promise<{ rules: ParserRule[] }>),
        fetch('/admin/settings', { credentials: 'include' }).then((x) => x.json() as Promise<{ settings: GatewaySettings }>),
        fetch('/admin/webhook-logs', { credentials: 'include' }).then((x) => x.json() as Promise<{ logs: LogItem[] }>),
        fetch('/admin/audit-logs', { credentials: 'include' }).then((x) => x.json() as Promise<{ logs: LogItem[] }>),
        fetch('/admin/2fa/status', { credentials: 'include' }).then((x) =>
          x.ok ? (x.json() as Promise<{ totp_enabled: boolean; recovery_codes_remaining: number }>) : null
        ),
      ]);
      setOrders(o.orders ?? []);
      setPayments(pay.payments ?? []);
      setProjects(p.projects ?? []);
      setDevices(d.devices ?? []);
      setRules(r.rules ?? []);
      setSettings(s.settings ?? null);
      setWebhookLogs(wl.logs ?? []);
      setAuditLogs(al.logs ?? []);
      if (tfa) {
        setTotpEnabled(tfa.totp_enabled);
        setRecoveryRemaining(tfa.recovery_codes_remaining ?? 0);
      }
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const res = await fetch('/admin/login', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      requires_2fa?: boolean;
      temp_token?: string;
    };
    if (!res.ok) {
      setError('পাসওয়ার্ড ভুল অথবা সার্ভার secret সেট করা নেই।');
      return;
    }
    setPassword('');
    if (json.requires_2fa && json.temp_token) {
      setTempToken(json.temp_token);
      setTwoFaCode('');
      return;
    }
    await loadAll();
  }

  async function handleVerify2fa(e: React.FormEvent) {
    e.preventDefault();
    if (!tempToken) return;
    setError('');
    const res = await fetch('/admin/login/verify-2fa', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(
        useRecovery
          ? { temp_token: tempToken, recovery_code: twoFaCode.trim() }
          : { temp_token: tempToken, code: twoFaCode.trim() }
      ),
    });
    if (!res.ok) {
      setError(useRecovery ? 'রিকভারি কোডটি সঠিক নয় বা ব্যবহৃত হয়ে গেছে।' : '৬ ডিজিটের কোডটি সঠিক নয়।');
      return;
    }
    setTempToken(null);
    setTwoFaCode('');
    await loadAll();
  }

  async function handleLogout() {
    await fetch('/admin/logout', { method: 'POST', credentials: 'include' });
    setAuthed(false);
    setTempToken(null);
  }

  async function createProject(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const res = await fetch('/admin/projects', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: prjName,
        brand_name: prjBrand || null,
        logo_url: prjLogo || null,
        default_redirect_url: prjRedirect || null,
        allowed_redirect_domains: prjDomains,
        bkash_enabled: prjBkash,
        nagad_enabled: prjNagad,
      }),
    });
    if (res.ok) {
      const json = (await res.json()) as { api_key: string; webhook_secret: string };
      setCreatedKey(json.api_key);
      setCreatedWebhookSecret(json.webhook_secret);
      setCreatedKeyNotice('নতুন প্রজেক্টের API Key (কপি করে সংরক্ষণ করুন):');
      setPrjName('');
      setPrjBrand('');
      setPrjLogo('');
      setPrjRedirect('');
      setPrjDomains('');
      await loadAll();
    } else {
      setError('প্রজেক্ট তৈরি করা যায়নি। সঠিক নাম ও HTTPS URL দিন।');
    }
  }

  async function toggleProjectMethod(p: ProjectItem, field: 'bkash_enabled' | 'nagad_enabled') {
    const nextBkash = field === 'bkash_enabled' ? p.bkash_enabled !== 1 : p.bkash_enabled === 1;
    const nextNagad = field === 'nagad_enabled' ? p.nagad_enabled !== 1 : p.nagad_enabled === 1;
    await fetch(`/admin/projects/${p.id}`, {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bkash_enabled: nextBkash, nagad_enabled: nextNagad }),
    });
    await loadAll();
  }

  async function rotateProjectKey(projectId: string) {
    if (!confirm('নতুন API Key তৈরি করলে পুরোনোটি বন্ধ হয়ে যাবে। নিশ্চিত?')) return;
    const res = await fetch(`/admin/projects/${projectId}/rotate-key`, {
      method: 'POST',
      credentials: 'include',
    });
    if (res.ok) {
      const json = (await res.json()) as { api_key: string };
      setCreatedKey(json.api_key);
      setCreatedWebhookSecret(null);
      setCreatedKeyNotice('নতুন API Key (পুরোনোটি বন্ধ হয়েছে — এখনই কপি করুন):');
      await loadAll();
    }
  }

  async function createDevice(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/admin/devices', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: devName }),
    });
    if (res.ok) {
      const json = (await res.json()) as { qr_payload: string };
      setQrDataUrl(await QRCode.toDataURL(json.qr_payload, { width: 240, margin: 2 }));
      setDevName('');
      await loadAll();
    }
  }

  if (!authed && tempToken) {
    return (
      <main className="min-h-screen flex items-center justify-center p-4 bg-obsidian">
        <form onSubmit={handleVerify2fa} className="w-full max-w-sm rounded-2xl border border-line bg-card p-6 space-y-4">
          <div>
            <h1 className="text-xl font-bold text-emeraldAccent">2FA যাচাই</h1>
            <p className="text-xs text-slate-400">
              {useRecovery ? 'আপনার একটি ৮ অক্ষরের রিকভারি কোড দিন' : 'Authenticator অ্যাপের ৬ ডিজিটের কোড দিন'}
            </p>
          </div>
          <input
            value={twoFaCode}
            onChange={(e) => setTwoFaCode(e.target.value)}
            required
            autoFocus
            placeholder={useRecovery ? 'XXXX-XXXX' : '123456'}
            className="w-full rounded-xl border border-line bg-obsidian px-3 py-2.5 text-center font-mono text-base tracking-widest focus:border-emeraldAccent focus:outline-none"
          />
          {error && <p className="text-xs text-rose-400">{error}</p>}
          <button type="submit" className="w-full rounded-xl bg-emeraldAccent py-2.5 text-sm font-semibold text-obsidian">
            যাচাই করুন
          </button>
          <div className="flex justify-between text-xs text-slate-400">
            <button type="button" onClick={() => { setUseRecovery(!useRecovery); setTwoFaCode(''); setError(''); }}>
              {useRecovery ? 'OTP কোড ব্যবহার করুন' : 'রিকভারি কোড ব্যবহার করুন'}
            </button>
            <button type="button" onClick={() => { setTempToken(null); setError(''); }}>
              বাতিল
            </button>
          </div>
        </form>
      </main>
    );
  }

  if (!authed) {
    return (
      <main className="min-h-screen flex items-center justify-center p-4 bg-obsidian">
        <form onSubmit={handleLogin} className="w-full max-w-sm rounded-2xl border border-line bg-card p-6 space-y-4">
          <div>
            <h1 className="text-xl font-bold text-emeraldAccent">BNPay অ্যাডমিন</h1>
            <p className="text-xs text-slate-400">আপনার Cloudflare ADMIN_PASSWORD দিয়ে লগইন করুন</p>
          </div>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            placeholder="অ্যাডমিন পাসওয়ার্ড"
            className="w-full rounded-xl border border-line bg-obsidian px-3 py-2.5 text-sm focus:border-emeraldAccent focus:outline-none"
          />
          {error && <p className="text-xs text-rose-400">{error}</p>}
          <button type="submit" className="w-full rounded-xl bg-emeraldAccent py-2.5 text-sm font-semibold text-obsidian">
            লগইন করুন
          </button>
        </form>
      </main>
    );
  }

  const tabs: [TabKey, string][] = [
    ['dash', 'ড্যাশবোর্ড'],
    ['orders', 'অর্ডার'],
    ['payments', 'পেমেন্ট'],
    ['projects', 'প্রজেক্ট'],
    ['devices', 'ডিভাইস'],
    ['parser', 'পার্সার'],
    ['settings', 'সেটিংস'],
    ['logs', 'লগ'],
  ];

  return (
    <div className="min-h-screen bg-obsidian p-4 md:p-6 max-w-5xl mx-auto space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
        <div>
          <h1 className="text-2xl font-bold text-emeraldAccent">BNPay</h1>
          <p className="text-xs text-slate-400">সেল্ফ-হোস্টেড বিকাশ/নগদ পেমেন্ট গেটওয়ে (বাংলাদেশ সময় UTC+6)</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShow2faModal(true)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium border ${
              totpEnabled ? 'border-emerald-500/40 text-emerald-300' : 'border-amber-500/40 text-amber-200'
            }`}
          >
            {totpEnabled ? '2FA চালু ✓' : '2FA চালু করুন'}
          </button>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="rounded-lg border border-line px-3 py-1.5 text-xs text-slate-300"
          >
            লগআউট
          </button>
        </div>
      </header>

      {!totpEnabled && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-200">
          <span>অ্যাডমিন প্যানেলের নিরাপত্তার জন্য টু-ফ্যাক্টর অথেন্টিকেশন (2FA) চালু করার পরামর্শ দেওয়া হচ্ছে। (SMS ফরোয়ার্ডারে 2FA লাগবে না।)</span>
          <button type="button" onClick={() => setShow2faModal(true)} className="rounded-lg bg-amber-400 px-3 py-1 text-obsidian font-semibold">
            এখনই সেটআপ
          </button>
        </div>
      )}

      <nav className="flex flex-wrap gap-2">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium border ${
              tab === key ? 'bg-emeraldAccent text-obsidian border-emeraldAccent' : 'border-line text-slate-300'
            }`}
          >
            {label}
          </button>
        ))}
      </nav>

      {tab === 'dash' && stats && (
        <section className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="rounded-xl border border-line bg-card p-4">
            <div className="text-xs text-slate-400">আজকের আয় (BDT)</div>
            <div className="font-mono text-xl font-bold text-emeraldAccent">{formatTk(stats.today_poisha)}</div>
          </div>
          <div className="rounded-xl border border-line bg-card p-4">
            <div className="text-xs text-slate-400">এই মাসের আয়</div>
            <div className="font-mono text-xl font-bold">{formatTk(stats.month_poisha)}</div>
          </div>
          <div className="rounded-xl border border-line bg-card p-4">
            <div className="text-xs text-slate-400">অপেক্ষমাণ / রিভিউ</div>
            <div className="font-mono text-xl font-bold text-amber-300">
              {stats.pending_count} / {stats.review_count}
            </div>
          </div>
          <div className="rounded-xl border border-line bg-card p-4">
            <div className="text-xs text-slate-400">ডিভাইস অনলাইন</div>
            <div className="font-mono text-xl font-bold">
              {stats.devices_online} / {stats.devices_total}
            </div>
          </div>
        </section>
      )}

      {tab === 'orders' && (
        <section className="space-y-2">
          {orders.map((o) => (
            <div key={o.id} className="rounded-xl border border-line bg-card p-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-mono text-xs text-slate-400">{o.id}</div>
                <div className="font-medium text-sm">
                  {o.project_name} · <span className="font-mono">{formatTk(o.amount_poisha)}</span>
                </div>
                <div className="text-xs text-slate-400">
                  TrxID: {o.trx_id || '—'} · অবস্থা: {o.status}
                </div>
              </div>
              {(o.status === 'review' || o.status === 'submitted') && (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await fetch(`/admin/orders/${o.id}/approve`, { method: 'POST', credentials: 'include' });
                      await loadAll();
                    }}
                    className="rounded-lg bg-emeraldAccent px-3 py-1.5 text-xs font-semibold text-obsidian"
                  >
                    অনুমোদন
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await fetch(`/admin/orders/${o.id}/reject`, { method: 'POST', credentials: 'include' });
                      await loadAll();
                    }}
                    className="rounded-lg border border-rose-500/40 px-3 py-1.5 text-xs text-rose-300"
                  >
                    বাতিল
                  </button>
                </div>
              )}
            </div>
          ))}
        </section>
      )}

      {tab === 'payments' && <PaymentsTab payments={payments} />}

      {tab === 'projects' && (
        <section className="space-y-4">
          <form onSubmit={createProject} className="rounded-xl border border-line bg-card p-4 space-y-3">
            <div className="grid md:grid-cols-3 gap-3">
              <input value={prjName} onChange={(e) => setPrjName(e.target.value)} required placeholder="প্রজেক্টের নাম" className="rounded-lg border border-line bg-obsidian px-3 py-2 text-sm" />
              <input value={prjBrand} onChange={(e) => setPrjBrand(e.target.value)} placeholder="আলাদা ব্র্যান্ড নাম (ঐচ্ছিক)" className="rounded-lg border border-line bg-obsidian px-3 py-2 text-sm" />
              <input value={prjLogo} onChange={(e) => setPrjLogo(e.target.value)} placeholder="লোগো HTTPS URL (ঐচ্ছিক)" className="rounded-lg border border-line bg-obsidian px-3 py-2 text-sm" />
              <input value={prjRedirect} onChange={(e) => setPrjRedirect(e.target.value)} placeholder="ডিফল্ট Redirect HTTPS URL (ঐচ্ছিক)" className="rounded-lg border border-line bg-obsidian px-3 py-2 text-sm md:col-span-2" />
              <input value={prjDomains} onChange={(e) => setPrjDomains(e.target.value)} placeholder="অনুমোদিত ডোমেইন (example.com)" className="rounded-lg border border-line bg-obsidian px-3 py-2 text-sm" />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-4 text-xs">
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={prjBkash} onChange={(e) => setPrjBkash(e.target.checked)} />
                  বিকাশ চালু
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={prjNagad} onChange={(e) => setPrjNagad(e.target.checked)} />
                  নগদ চালু
                </label>
              </div>
              <button type="submit" className="rounded-lg bg-emeraldAccent px-4 py-2 text-sm font-semibold text-obsidian">
                তৈরি করুন
              </button>
            </div>
            {error && <p className="text-xs text-rose-400">{error}</p>}
          </form>

          {createdKey && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs font-mono space-y-1 break-all">
              <div>{createdKeyNotice || 'একবারের API Key (কপি করে সংরক্ষণ করুন):'} {createdKey}</div>
              {createdWebhookSecret && <div>Webhook Secret: {createdWebhookSecret}</div>}
            </div>
          )}

          <div className="space-y-2">
            {projects.map((p) => (
              <div key={p.id} className="rounded-xl border border-line bg-card p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-semibold flex items-center gap-2">
                    <span>{p.name} {p.brand_name ? `(${p.brand_name})` : ''}</span>
                    <span className={`text-[10px] px-2 py-0.5 rounded-full ${p.enabled === 1 ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-700 text-slate-300'}`}>
                      {p.enabled === 1 ? 'চালু' : 'বন্ধ'}
                    </span>
                  </div>
                  <div className="text-xs font-mono text-slate-400">{p.api_key_prefix}…</div>
                  {p.default_redirect_url && (
                    <div className="text-[11px] text-slate-400 truncate max-w-md">Redirect: {p.default_redirect_url}</div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => void toggleProjectMethod(p, 'bkash_enabled')}
                    className={`rounded-full px-2.5 py-1 border ${p.bkash_enabled === 1 ? 'border-pink-500/50 text-pink-300' : 'border-line text-slate-500'}`}
                  >
                    bKash {p.bkash_enabled === 1 ? '✓' : '✕'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void toggleProjectMethod(p, 'nagad_enabled')}
                    className={`rounded-full px-2.5 py-1 border ${p.nagad_enabled === 1 ? 'border-orange-500/50 text-orange-300' : 'border-line text-slate-500'}`}
                  >
                    Nagad {p.nagad_enabled === 1 ? '✓' : '✕'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setManagingProject(p)}
                    className="rounded-lg bg-emeraldAccent/15 border border-emeraldAccent/40 px-3 py-1 text-emeraldAccent font-medium"
                  >
                    ম্যানেজ
                  </button>
                  <button
                    type="button"
                    onClick={() => void rotateProjectKey(p.id)}
                    className="rounded-lg border border-line px-2.5 py-1 text-slate-300"
                  >
                    Key বদল
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {tab === 'devices' && (
        <section className="space-y-4">
          <form onSubmit={createDevice} className="rounded-xl border border-line bg-card p-4 flex gap-3">
            <input value={devName} onChange={(e) => setDevName(e.target.value)} required placeholder="ফোনের নাম (যেমন: Merchant Phone)" className="flex-1 rounded-lg border border-line bg-obsidian px-3 py-2 text-sm" />
            <button type="submit" className="rounded-lg bg-emeraldAccent px-4 py-2 text-sm font-semibold text-obsidian">
              ডিভাইস যুক্ত
            </button>
          </form>
          {qrDataUrl && (
            <div className="rounded-xl border border-line bg-card p-4 text-center space-y-2">
              <p className="text-xs text-slate-300">BNPay Android অ্যাপ দিয়ে এই QR স্ক্যান করুন (শুধু একবার দেখাবে)</p>
              <img src={qrDataUrl} alt="Device pairing QR" className="mx-auto rounded-xl bg-white p-2" />
            </div>
          )}
          <div className="space-y-2">
            {devices.map((d) => (
              <div key={d.id} className="rounded-xl border border-line bg-card p-4 flex items-center justify-between gap-2">
                <div>
                  <div className="font-semibold">{d.name}</div>
                  <div className="text-xs font-mono text-slate-400">
                    {d.id} · {d.key_prefix}…
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className={`text-xs ${d.online ? 'text-emerald-400' : 'text-slate-400'}`}>
                    {d.revoked ? 'বাতিল' : d.online ? 'অনলাইন' : 'অফলাইন'}
                  </span>
                  {!d.revoked && (
                    <button
                      type="button"
                      onClick={async () => {
                        await fetch(`/admin/devices/${d.id}/revoke`, { method: 'POST', credentials: 'include' });
                        await loadAll();
                      }}
                      className="rounded-lg border border-rose-500/40 px-2.5 py-1 text-xs text-rose-300"
                    >
                      বাতিল
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {tab === 'parser' && <ParserRulesTab rules={rules} onReload={loadAll} />}
      {tab === 'settings' && settings && <SettingsTab settings={settings} onReload={loadAll} />}
      {tab === 'logs' && <LogsTab webhookLogs={webhookLogs} auditLogs={auditLogs} />}

      {show2faModal && (
        <AdminSecurityModal
          totpEnabled={totpEnabled}
          recoveryRemaining={recoveryRemaining}
          onChanged={loadAll}
          onClose={() => setShow2faModal(false)}
        />
      )}

      {managingProject && (
        <AdminProjectManagerModal
          project={managingProject}
          onClose={() => setManagingProject(null)}
          onSaved={async (newKey, rotated) => {
            if (rotated && newKey) {
              setCreatedKey(newKey);
              setCreatedWebhookSecret(null);
              setCreatedKeyNotice('প্রজেক্ট এডিটের পর নতুন API Key তৈরি হয়েছে (পুরোনোটি বন্ধ — এখনই কপি করুন):');
            }
            await loadAll();
          }}
          onDeleted={async () => {
            await loadAll();
          }}
        />
      )}
    </div>
  );
}
