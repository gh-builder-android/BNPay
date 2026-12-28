import { useState } from 'react';

export interface ParserRule {
  id: string;
  method: 'bkash' | 'nagad';
  name: string;
  sender_pattern: string;
  body_regex: string;
  amount_group: number;
  trx_id_group: number;
  reject_keywords: string;
  enabled: number;
  notes: string | null;
}

export interface GatewaySettings {
  business_name: string;
  logo_url: string | null;
  bkash_number: string;
  bkash_type: string;
  nagad_number: string;
  nagad_type: string;
  order_expiry_minutes: number;
  sms_window_before_minutes: number;
}

export interface PaymentItem {
  id: string;
  method: string;
  trx_id: string;
  amount_poisha: number;
  sender: string;
  status: string;
  order_id: string | null;
  received_at: number;
}

export interface LogItem {
  id: string;
  event?: string;
  action?: string;
  url?: string;
  status_code?: number | null;
  delivered?: number;
  actor?: string;
  target_type?: string;
  target_id?: string;
  created_at: number;
}

const formatTk = (p: number) => `৳${(p / 100).toFixed(2)}`;

export function ParserRulesTab({ rules, onReload }: { rules: ParserRule[]; onReload: () => Promise<void> }) {
  const [sender, setSender] = useState('bKash');
  const [smsBody, setSmsBody] = useState('');
  const [testResult, setTestResult] = useState<string>('');
  const [editing, setEditing] = useState<ParserRule | null>(null);
  const [saveMsg, setSaveMsg] = useState('');

  async function runTest(e: React.FormEvent) {
    e.preventDefault();
    setTestResult('পরীক্ষা হচ্ছে...');
    const res = await fetch('/admin/parser-rules/test', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sender, body: smsBody }),
    });
    const json = (await res.json()) as {
      result?: { accepted: boolean; method?: string; amountPoisha?: number; trxId?: string; reason?: string };
    };
    if (json.result?.accepted) {
      setTestResult(
        `ম্যাচ হয়েছে ✓ · মাধ্যম: ${json.result.method} · পরিমাণ: ${formatTk(json.result.amountPoisha ?? 0)} · TrxID: ${json.result.trxId}`
      );
    } else {
      setTestResult(`ম্যাচ হয়নি ✕ · কারণ: ${json.result?.reason ?? 'unknown'}`);
    }
  }

  async function saveRule(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setSaveMsg('');
    const res = await fetch(`/admin/parser-rules/${editing.id}`, {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sender_pattern: editing.sender_pattern,
        body_regex: editing.body_regex,
        amount_group: Number(editing.amount_group),
        trx_id_group: Number(editing.trx_id_group),
        reject_keywords: editing.reject_keywords,
        enabled: editing.enabled === 1,
      }),
    });
    if (res.ok) {
      setSaveMsg('পার্সার রুল সংরক্ষিত হয়েছে ✓');
      setEditing(null);
      await onReload();
    } else {
      setSaveMsg('সংরক্ষণ ব্যর্থ — Regex সঠিক কিনা যাচাই করুন।');
    }
  }

  return (
    <section className="space-y-4">
      <form onSubmit={runTest} className="rounded-xl border border-line bg-card p-4 space-y-3">
        <h3 className="font-semibold text-sm text-emeraldAccent">SMS পার্সার টেস্টার</h3>
        <input
          value={sender}
          onChange={(e) => setSender(e.target.value)}
          placeholder="Sender (যেমন: bKash বা NAGAD)"
          className="w-full rounded-lg border border-line bg-obsidian px-3 py-2 text-sm"
        />
        <textarea
          value={smsBody}
          onChange={(e) => setSmsBody(e.target.value)}
          rows={3}
          required
          placeholder="আসল SMS টেক্সট এখানে পেস্ট করুন (নগদ/বিকাশ যাচাইয়ের জন্য)"
          className="w-full rounded-lg border border-line bg-obsidian px-3 py-2 text-sm font-mono"
        />
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="rounded-lg bg-emeraldAccent px-4 py-2 text-xs font-semibold text-obsidian">
            টেস্ট করুন
          </button>
          {testResult && <span className="text-xs text-slate-200">{testResult}</span>}
        </div>
      </form>

      {saveMsg && <p className="text-xs text-emerald-300">{saveMsg}</p>}

      {rules.map((r) => (
        <div key={r.id} className="rounded-xl border border-line bg-card p-4 space-y-2">
          <div className="flex items-center justify-between">
            <div>
              <div className="font-semibold text-sm">
                {r.name} <span className="text-xs font-mono text-slate-400">({r.method})</span>
              </div>
              <div className="text-xs text-slate-400">Sender: {r.sender_pattern}</div>
            </div>
            <button
              type="button"
              onClick={() => setEditing(r)}
              className="rounded-lg border border-line px-3 py-1.5 text-xs"
            >
              এডিট
            </button>
          </div>
          <div className="rounded bg-obsidian p-2 font-mono text-[11px] text-slate-300 break-all">{r.body_regex}</div>
        </div>
      ))}

      {editing && (
        <form onSubmit={saveRule} className="rounded-xl border border-emeraldAccent/40 bg-card p-4 space-y-3">
          <h4 className="font-semibold text-sm">এডিট: {editing.name}</h4>
          <input
            value={editing.sender_pattern}
            onChange={(e) => setEditing({ ...editing, sender_pattern: e.target.value })}
            placeholder="Sender Regex"
            className="w-full rounded-lg border border-line bg-obsidian px-3 py-2 font-mono text-xs"
          />
          <textarea
            value={editing.body_regex}
            onChange={(e) => setEditing({ ...editing, body_regex: e.target.value })}
            rows={3}
            placeholder="Body Regex"
            className="w-full rounded-lg border border-line bg-obsidian px-3 py-2 font-mono text-xs"
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              type="number"
              min={1}
              max={10}
              value={editing.amount_group}
              onChange={(e) => setEditing({ ...editing, amount_group: Number(e.target.value) })}
              className="rounded-lg border border-line bg-obsidian px-3 py-2 text-xs"
              placeholder="Amount Group"
            />
            <input
              type="number"
              min={1}
              max={10}
              value={editing.trx_id_group}
              onChange={(e) => setEditing({ ...editing, trx_id_group: Number(e.target.value) })}
              className="rounded-lg border border-line bg-obsidian px-3 py-2 text-xs"
              placeholder="TrxID Group"
            />
          </div>
          <input
            value={editing.reject_keywords}
            onChange={(e) => setEditing({ ...editing, reject_keywords: e.target.value })}
            placeholder="Reject Keywords (comma separated)"
            className="w-full rounded-lg border border-line bg-obsidian px-3 py-2 text-xs"
          />
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={editing.enabled === 1}
              onChange={(e) => setEditing({ ...editing, enabled: e.target.checked ? 1 : 0 })}
            />
            রুল চালু রাখুন
          </label>
          <div className="flex gap-2">
            <button type="submit" className="rounded-lg bg-emeraldAccent px-4 py-2 text-xs font-semibold text-obsidian">
              সংরক্ষণ করুন
            </button>
            <button type="button" onClick={() => setEditing(null)} className="rounded-lg border border-line px-4 py-2 text-xs">
              বাতিল
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

export function SettingsTab({
  settings,
  onReload,
}: {
  settings: GatewaySettings;
  onReload: () => Promise<void>;
}) {
  const [form, setForm] = useState<GatewaySettings>(settings);
  const [msg, setMsg] = useState('');

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setMsg('');
    const res = await fetch('/admin/settings', {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        business_name: form.business_name,
        logo_url: form.logo_url || null,
        bkash_number: form.bkash_number,
        bkash_type: form.bkash_type,
        nagad_number: form.nagad_number,
        nagad_type: form.nagad_type,
        order_expiry_minutes: Number(form.order_expiry_minutes),
        sms_window_before_minutes: Number(form.sms_window_before_minutes),
      }),
    });
    if (res.ok) {
      setMsg('সেটিংস সংরক্ষিত হয়েছে ✓');
      await onReload();
    } else {
      setMsg('সেটিংস সংরক্ষণ করা যায়নি।');
    }
  }

  return (
    <form onSubmit={save} className="rounded-xl border border-line bg-card p-4 space-y-3">
      <div className="grid md:grid-cols-2 gap-3">
        <label className="space-y-1 text-xs">
          <span className="text-slate-400">ব্যবসার নাম</span>
          <input value={form.business_name} onChange={(e) => setForm({ ...form, business_name: e.target.value })} className="w-full rounded-lg border border-line bg-obsidian px-3 py-2 text-sm" />
        </label>
        <label className="space-y-1 text-xs">
          <span className="text-slate-400">ডিফল্ট লোগো HTTPS URL</span>
          <input value={form.logo_url ?? ''} onChange={(e) => setForm({ ...form, logo_url: e.target.value })} className="w-full rounded-lg border border-line bg-obsidian px-3 py-2 text-sm" />
        </label>
        <label className="space-y-1 text-xs">
          <span className="text-slate-400">বিকাশ নম্বর</span>
          <input value={form.bkash_number} onChange={(e) => setForm({ ...form, bkash_number: e.target.value })} className="w-full rounded-lg border border-line bg-obsidian px-3 py-2 font-mono text-sm" />
        </label>
        <label className="space-y-1 text-xs">
          <span className="text-slate-400">বিকাশ ধরন</span>
          <select value={form.bkash_type} onChange={(e) => setForm({ ...form, bkash_type: e.target.value })} className="w-full rounded-lg border border-line bg-obsidian px-3 py-2 text-sm">
            <option value="Personal">Personal (Send Money)</option>
            <option value="Merchant">Merchant (Payment)</option>
            <option value="Agent">Agent (Cash Out)</option>
          </select>
        </label>
        <label className="space-y-1 text-xs">
          <span className="text-slate-400">নগদ নম্বর</span>
          <input value={form.nagad_number} onChange={(e) => setForm({ ...form, nagad_number: e.target.value })} className="w-full rounded-lg border border-line bg-obsidian px-3 py-2 font-mono text-sm" />
        </label>
        <label className="space-y-1 text-xs">
          <span className="text-slate-400">নগদ ধরন</span>
          <select value={form.nagad_type} onChange={(e) => setForm({ ...form, nagad_type: e.target.value })} className="w-full rounded-lg border border-line bg-obsidian px-3 py-2 text-sm">
            <option value="Personal">Personal (Send Money)</option>
            <option value="Merchant">Merchant (Payment)</option>
            <option value="Agent">Agent (Cash Out)</option>
          </select>
        </label>
        <label className="space-y-1 text-xs">
          <span className="text-slate-400">অর্ডার মেয়াদ (মিনিট)</span>
          <input type="number" min={5} max={1440} value={form.order_expiry_minutes} onChange={(e) => setForm({ ...form, order_expiry_minutes: Number(e.target.value) })} className="w-full rounded-lg border border-line bg-obsidian px-3 py-2 text-sm" />
        </label>
        <label className="space-y-1 text-xs">
          <span className="text-slate-400">SMS সময়সীমা (মিনিট)</span>
          <input type="number" min={1} max={120} value={form.sms_window_before_minutes} onChange={(e) => setForm({ ...form, sms_window_before_minutes: Number(e.target.value) })} className="w-full rounded-lg border border-line bg-obsidian px-3 py-2 text-sm" />
        </label>
      </div>
      <div className="flex items-center gap-3">
        <button type="submit" className="rounded-xl bg-emeraldAccent px-5 py-2.5 text-sm font-semibold text-obsidian">
          সংরক্ষণ করুন
        </button>
        {msg && <span className="text-xs text-emerald-300">{msg}</span>}
      </div>
    </form>
  );
}

export function LogsTab({ webhookLogs, auditLogs }: { webhookLogs: LogItem[]; auditLogs: LogItem[] }) {
  const [view, setView] = useState<'webhook' | 'audit'>('webhook');
  const items = view === 'webhook' ? webhookLogs : auditLogs;

  return (
    <section className="space-y-3">
      <div className="flex gap-2">
        <button type="button" onClick={() => setView('webhook')} className={`rounded-lg px-3 py-1.5 text-xs border ${view === 'webhook' ? 'bg-emeraldAccent text-obsidian border-emeraldAccent' : 'border-line text-slate-300'}`}>
          ওয়েবহুক লগ ({webhookLogs.length})
        </button>
        <button type="button" onClick={() => setView('audit')} className={`rounded-lg px-3 py-1.5 text-xs border ${view === 'audit' ? 'bg-emeraldAccent text-obsidian border-emeraldAccent' : 'border-line text-slate-300'}`}>
          অডিট লগ ({auditLogs.length})
        </button>
      </div>
      {items.length === 0 ? (
        <p className="rounded-xl border border-line bg-card p-4 text-xs text-slate-400">কোনো লগ নেই।</p>
      ) : (
        <div className="space-y-2">
          {items.map((l) => (
            <div key={l.id} className="rounded-xl border border-line bg-card p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <div className="font-mono text-slate-200">{l.event ?? l.action}</div>
                <div className="text-slate-400 truncate max-w-md">{l.url ?? `${l.actor ?? 'admin'} · ${l.target_type ?? ''}`}</div>
              </div>
              <div className="text-right font-mono text-slate-300">
                <div>
                  {l.delivered !== undefined
                    ? `${l.delivered === 1 ? 'পাঠানো হয়েছে' : 'অপেক্ষমাণ'}${l.status_code ? ` · HTTP ${l.status_code}` : ''}`
                    : (l.target_id ?? 'OK')}
                </div>
                <div className="text-[10px] text-slate-500">{new Date(l.created_at * 1000).toLocaleString()}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export function PaymentsTab({ payments }: { payments: PaymentItem[] }) {
  return (
    <section className="space-y-2">
      {payments.length === 0 ? (
        <p className="rounded-xl border border-line bg-card p-4 text-xs text-slate-400">কোনো SMS পেমেন্ট পাওয়া যায়নি।</p>
      ) : (
        payments.map((p) => (
          <div key={p.id} className="rounded-xl border border-line bg-card p-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-mono text-sm font-semibold">
                {p.trx_id} · <span className="text-emeraldAccent">{formatTk(p.amount_poisha)}</span>
              </div>
              <div className="text-xs text-slate-400">
                {p.method.toUpperCase()} · {p.sender} · {p.order_id ?? 'আনম্যাচড'}
              </div>
            </div>
            <span className={`text-xs px-2 py-0.5 rounded-full ${p.status === 'matched' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300'}`}>
              {p.status}
            </span>
          </div>
        ))
      )}
    </section>
  );
}
