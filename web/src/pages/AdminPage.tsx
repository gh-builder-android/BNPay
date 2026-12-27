import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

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
  enabled: number;
}

interface DeviceItem {
  id: string;
  name: string;
  key_prefix: string;
  online: boolean;
  revoked: number;
}

const formatTk = (poisha: number) => `৳${(poisha / 100).toFixed(2)}`;

export default function AdminPage() {
  const [authed, setAuthed] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'dash' | 'orders' | 'projects' | 'devices'>('dash');
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [devices, setDevices] = useState<DeviceItem[]>([]);
  const [createdKey, setCreatedKey] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  const [prjName, setPrjName] = useState('');
  const [prjBrand, setPrjBrand] = useState('');
  const [prjLogo, setPrjLogo] = useState('');
  const [devName, setDevName] = useState('');

  async function loadAll() {
    const res = await fetch('/admin/dashboard', { credentials: 'include' });
    if (res.status === 401) {
      setAuthed(false);
      return;
    }
    if (res.ok) {
      setAuthed(true);
      setStats((await res.json()) as DashboardStats);
      const [o, p, d] = await Promise.all([
        fetch('/admin/orders', { credentials: 'include' }).then((r) => r.json() as Promise<{ orders: OrderItem[] }>),
        fetch('/admin/projects', { credentials: 'include' }).then((r) => r.json() as Promise<{ projects: ProjectItem[] }>),
        fetch('/admin/devices', { credentials: 'include' }).then((r) => r.json() as Promise<{ devices: DeviceItem[] }>),
      ]);
      setOrders(o.orders ?? []);
      setProjects(p.projects ?? []);
      setDevices(d.devices ?? []);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const res = await fetch('/admin/login', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    if (!res.ok) {
      setError('পাসওয়ার্ড ভুল অথবা সার্ভার secret সেট করা নেই।');
      return;
    }
    setPassword('');
    await loadAll();
  }

  async function createProject(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/admin/projects', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: prjName,
        brand_name: prjBrand || null,
        logo_url: prjLogo || null,
      }),
    });
    if (res.ok) {
      const json = (await res.json()) as { api_key: string };
      setCreatedKey(json.api_key);
      setPrjName('');
      setPrjBrand('');
      setPrjLogo('');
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

  if (!authed) {
    return (
      <main className="min-h-screen flex items-center justify-center p-4 bg-obsidian">
        <form onSubmit={handleLogin} className="w-full max-w-sm rounded-2xl border border-line bg-card p-6 space-y-4">
          <div>
            <h1 className="text-xl font-bold text-emeraldAccent">BNPay অ্যাডমিন</h1>
            <p className="text-xs text-slate-400">আপনার Cloudflare ADMIN_PASSWORD দিয়ে লগইন করুন</p>
          </div>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            placeholder="অ্যাডমিন পাসওয়ার্ড"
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

  return (
    <div className="min-h-screen bg-obsidian p-4 md:p-6 max-w-5xl mx-auto space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
        <div>
          <h1 className="text-2xl font-bold text-emeraldAccent">BNPay</h1>
          <p className="text-xs text-slate-400">সেল্ফ-হোস্টেড বিকাশ/নগদ পেমেন্ট গেটওয়ে</p>
        </div>
        <nav className="flex gap-2">
          {([
            ['dash', 'ড্যাশবোর্ড'],
            ['orders', 'অর্ডার'],
            ['projects', 'প্রজেক্ট'],
            ['devices', 'ডিভাইস'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium border ${
                tab === key ? 'bg-emeraldAccent text-obsidian border-emeraldAccent' : 'border-line text-slate-300'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>
      </header>

      {tab === 'dash' && stats && (
        <section className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="rounded-xl border border-line bg-card p-4">
            <div className="text-xs text-slate-400">আজকের আয়</div>
            <div className="font-mono text-xl font-bold text-emeraldAccent">{formatTk(stats.today_poisha)}</div>
          </div>
          <div className="rounded-xl border border-line bg-card p-4">
            <div className="text-xs text-slate-400">এই মাসের আয়</div>
            <div className="font-mono text-xl font-bold">{formatTk(stats.month_poisha)}</div>
          </div>
          <div className="rounded-xl border border-line bg-card p-4">
            <div className="text-xs text-slate-400">অপেক্ষমাণ / রিভিউ</div>
            <div className="font-mono text-xl font-bold text-amber-300">{stats.pending_count} / {stats.review_count}</div>
          </div>
          <div className="rounded-xl border border-line bg-card p-4">
            <div className="text-xs text-slate-400">ডিভাইস অনলাইন</div>
            <div className="font-mono text-xl font-bold">{stats.devices_online} / {stats.devices_total}</div>
          </div>
        </section>
      )}

      {tab === 'orders' && (
        <section className="space-y-2">
          {orders.map((o) => (
            <div key={o.id} className="rounded-xl border border-line bg-card p-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-mono text-xs text-slate-400">{o.id}</div>
                <div className="font-medium text-sm">{o.project_name} · <span className="font-mono">{formatTk(o.amount_poisha)}</span></div>
                <div className="text-xs text-slate-400">TrxID: {o.trx_id || '—'} · অবস্থা: {o.status}</div>
              </div>
              {(o.status === 'review' || o.status === 'submitted') && (
                <div className="flex gap-2">
                  <button
                    onClick={async () => {
                      await fetch(`/admin/orders/${o.id}/approve`, { method: 'POST', credentials: 'include' });
                      await loadAll();
                    }}
                    className="rounded-lg bg-emeraldAccent px-3 py-1.5 text-xs font-semibold text-obsidian"
                  >
                    অনুমোদন
                  </button>
                  <button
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

      {tab === 'projects' && (
        <section className="space-y-4">
          <form onSubmit={createProject} className="rounded-xl border border-line bg-card p-4 grid md:grid-cols-4 gap-3">
            <input value={prjName} onChange={(e) => setPrjName(e.target.value)} required placeholder="প্রজেক্টের নাম" className="rounded-lg border border-line bg-obsidian px-3 py-2 text-sm" />
            <input value={prjBrand} onChange={(e) => setPrjBrand(e.target.value)} placeholder="আলাদা ব্র্যান্ড নাম (ঐচ্ছিক)" className="rounded-lg border border-line bg-obsidian px-3 py-2 text-sm" />
            <input value={prjLogo} onChange={(e) => setPrjLogo(e.target.value)} placeholder="লোগো HTTPS URL (ঐচ্ছিক)" className="rounded-lg border border-line bg-obsidian px-3 py-2 text-sm" />
            <button type="submit" className="rounded-lg bg-emeraldAccent px-4 py-2 text-sm font-semibold text-obsidian">তৈরি করুন</button>
          </form>
          {createdKey && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs font-mono break-all">
              একবারের API Key (কপি করে সংরক্ষণ করুন): {createdKey}
            </div>
          )}
          <div className="space-y-2">
            {projects.map((p) => (
              <div key={p.id} className="rounded-xl border border-line bg-card p-4 flex items-center justify-between gap-2">
                <div>
                  <div className="font-semibold">{p.name} {p.brand_name ? `(${p.brand_name})` : ''}</div>
                  <div className="text-xs font-mono text-slate-400">{p.api_key_prefix}…</div>
                </div>
                <span className={`text-xs px-2 py-0.5 rounded-full ${p.enabled ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'}`}>
                  {p.enabled ? 'চালু' : 'বন্ধ'}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {tab === 'devices' && (
        <section className="space-y-4">
          <form onSubmit={createDevice} className="rounded-xl border border-line bg-card p-4 flex gap-3">
            <input value={devName} onChange={(e) => setDevName(e.target.value)} required placeholder="ফোনের নাম (যেমন: Merchant Phone)" className="flex-1 rounded-lg border border-line bg-obsidian px-3 py-2 text-sm" />
            <button type="submit" className="rounded-lg bg-emeraldAccent px-4 py-2 text-sm font-semibold text-obsidian">ডিভাইস যুক্ত</button>
          </form>
          {qrDataUrl && (
            <div className="rounded-xl border border-line bg-card p-4 text-center space-y-2">
              <p className="text-xs text-slate-300">BNPay Android অ্যাপ দিয়ে এই QR স্ক্যান করুন (শুধু একবার দেখাবে)</p>
              <img src={qrDataUrl} alt="Device pairing QR" className="mx-auto rounded-xl" />
            </div>
          )}
          <div className="space-y-2">
            {devices.map((d) => (
              <div key={d.id} className="rounded-xl border border-line bg-card p-4 flex items-center justify-between">
                <div>
                  <div className="font-semibold">{d.name}</div>
                  <div className="text-xs font-mono text-slate-400">{d.id} · {d.key_prefix}…</div>
                </div>
                <span className={`text-xs ${d.online ? 'text-emerald-400' : 'text-slate-400'}`}>
                  {d.revoked ? 'বাতিল' : d.online ? 'অনলাইন' : 'অফলাইন'}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
