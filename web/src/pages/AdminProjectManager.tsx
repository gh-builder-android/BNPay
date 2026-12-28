import { useState } from 'react';

export interface ManagedProject {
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

interface Props {
  project: ManagedProject;
  onClose: () => void;
  onSaved: (newApiKey: string | null, rotated: boolean) => Promise<void>;
  onDeleted: () => Promise<void>;
}

export default function AdminProjectManagerModal({ project, onClose, onSaved, onDeleted }: Props) {
  const [name, setName] = useState(project.name);
  const [brandName, setBrandName] = useState(project.brand_name ?? '');
  const [logoUrl, setLogoUrl] = useState(project.logo_url ?? '');
  const [webhookUrl, setWebhookUrl] = useState(project.webhook_url ?? '');
  const [defaultRedirect, setDefaultRedirect] = useState(project.default_redirect_url ?? '');
  const [allowedDomains, setAllowedDomains] = useState(project.allowed_redirect_domains ?? '');
  const [bkashEnabled, setBkashEnabled] = useState(project.bkash_enabled === 1);
  const [nagadEnabled, setNagadEnabled] = useState(project.nagad_enabled === 1);
  const [enabled, setEnabled] = useState(project.enabled === 1);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [deleteStep, setDeleteStep] = useState<0 | 1 | 2>(0);
  const [confirmName, setConfirmName] = useState('');

  const identityChanged =
    name.trim() !== project.name ||
    (brandName.trim() || null) !== (project.brand_name || null) ||
    (logoUrl.trim() || null) !== (project.logo_url || null) ||
    (webhookUrl.trim() || null) !== (project.webhook_url || null) ||
    allowedDomains.trim() !== (project.allowed_redirect_domains || '') ||
    (defaultRedirect.trim() || null) !== (project.default_redirect_url || null);

  async function saveChanges(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await fetch(`/admin/projects/${project.id}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          brand_name: brandName.trim() || null,
          logo_url: logoUrl.trim() || null,
          webhook_url: webhookUrl.trim() || null,
          default_redirect_url: defaultRedirect.trim() || null,
          allowed_redirect_domains: allowedDomains.trim(),
          bkash_enabled: bkashEnabled,
          nagad_enabled: nagadEnabled,
          enabled,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        key_rotated?: boolean;
        api_key?: string | null;
      };
      if (!res.ok) {
        setError(`সংরক্ষণ করা যায়নি: ${json.error ?? 'তথ্য যাচাই করুন'}`);
        return;
      }
      await onSaved(json.api_key ?? null, Boolean(json.key_rotated));
      onClose();
    } catch {
      setError('ইন্টারনেট সমস্যা। আবার চেষ্টা করুন।');
    } finally {
      setBusy(false);
    }
  }

  async function rotateKeyOnly() {
    if (!confirm('ম্যানুয়ালি নতুন API Key তৈরি করলে পুরোনোটি বন্ধ হয়ে যাবে। নিশ্চিত?')) return;
    setError('');
    setBusy(true);
    try {
      const res = await fetch(`/admin/projects/${project.id}/rotate-key`, {
        method: 'POST',
        credentials: 'include',
      });
      const json = (await res.json().catch(() => ({}))) as { api_key?: string };
      if (!res.ok || !json.api_key) {
        setError('API Key পরিবর্তন করা যায়নি।');
        return;
      }
      await onSaved(json.api_key, true);
      onClose();
    } catch {
      setError('ইন্টারনেট সমস্যা।');
    } finally {
      setBusy(false);
    }
  }

  async function permanentDelete() {
    if (confirmName.trim() !== project.name) return;
    setError('');
    setBusy(true);
    try {
      const res = await fetch(`/admin/projects/${project.id}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm_name: confirmName.trim() }),
      });
      if (!res.ok) {
        setError('প্রজেক্ট ডিলিট করা যায়নি। নামটি হুবহু মিলিয়ে নিন।');
        return;
      }
      await onDeleted();
      onClose();
    } catch {
      setError('ইন্টারনেট সমস্যা।');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 overflow-y-auto">
      <div className="w-full max-w-lg rounded-2xl border border-line bg-card p-5 space-y-4 my-8">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-emeraldAccent">প্রজেক্ট ম্যানেজার</h2>
            <p className="text-xs font-mono text-slate-400">
              {project.name} · {project.api_key_prefix}…
            </p>
          </div>
          <button type="button" onClick={onClose} className="text-xs text-slate-400 hover:text-white">
            বন্ধ করুন
          </button>
        </div>

        <form onSubmit={saveChanges} className="space-y-3">
          <div className="rounded-xl border border-line bg-obsidian p-3 space-y-2">
            <p className="text-[11px] text-slate-400">
              দ্রুত চালু/বন্ধ (এগুলোতে নতুন API Key তৈরি হবে না — দুটিই চালু বা দুটিই বন্ধ রাখা যাবে):
            </p>
            <div className="flex flex-wrap gap-4 text-xs">
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
                প্রজেক্ট চালু
              </label>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={bkashEnabled} onChange={(e) => setBkashEnabled(e.target.checked)} />
                বিকাশ চালু
              </label>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={nagadEnabled} onChange={(e) => setNagadEnabled(e.target.checked)} />
                নগদ চালু
              </label>
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-400">প্রজেক্টের নাম</span>
              <input value={name} onChange={(e) => setName(e.target.value)} required className="w-full rounded-lg border border-line bg-obsidian px-3 py-2 text-sm" />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">ব্র্যান্ড নাম (ঐচ্ছিক)</span>
              <input value={brandName} onChange={(e) => setBrandName(e.target.value)} className="w-full rounded-lg border border-line bg-obsidian px-3 py-2 text-sm" />
            </label>
            <label className="space-y-1 md:col-span-2">
              <span className="text-slate-400">লোগো HTTPS URL (ঐচ্ছিক)</span>
              <input value={logoUrl} onChange={(e) => setLogoUrl(e.target.value)} className="w-full rounded-lg border border-line bg-obsidian px-3 py-2 text-sm" />
            </label>
            <label className="space-y-1 md:col-span-2">
              <span className="text-slate-400">Webhook HTTPS URL (ঐচ্ছিক)</span>
              <input value={webhookUrl} onChange={(e) => setWebhookUrl(e.target.value)} className="w-full rounded-lg border border-line bg-obsidian px-3 py-2 text-sm" />
            </label>
            <label className="space-y-1 md:col-span-2">
              <span className="text-slate-400">ডিফল্ট Redirect HTTPS URL (ঐচ্ছিক)</span>
              <input value={defaultRedirect} onChange={(e) => setDefaultRedirect(e.target.value)} className="w-full rounded-lg border border-line bg-obsidian px-3 py-2 text-sm" />
            </label>
            <label className="space-y-1 md:col-span-2">
              <span className="text-slate-400">অনুমোদিত Redirect ডোমেইন (কমা দিয়ে)</span>
              <input value={allowedDomains} onChange={(e) => setAllowedDomains(e.target.value)} className="w-full rounded-lg border border-line bg-obsidian px-3 py-2 text-sm" />
            </label>
          </div>

          {identityChanged ? (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-200">
              নাম/লোগো/URL পরিবর্তন করেছেন — সংরক্ষণ করলে স্বয়ংক্রিয়ভাবে একটি <b>নতুন API Key</b> তৈরি হবে এবং পুরোনোটি বাতিল হবে।
            </div>
          ) : (
            <p className="text-[11px] text-slate-400">
              শুধু বিকাশ/নগদ বা প্রজেক্ট চালু/বন্ধ করলে আগের API Key-ই কাজ করবে।
            </p>
          )}

          {error && <p className="text-xs text-rose-400">{error}</p>}

          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy} className="flex-1 rounded-xl bg-emeraldAccent py-2.5 text-sm font-semibold text-obsidian">
              {busy ? 'সংরক্ষণ হচ্ছে...' : identityChanged ? 'সংরক্ষণ ও নতুন API Key তৈরি' : 'সংরক্ষণ করুন'}
            </button>
            <button type="button" onClick={() => void rotateKeyOnly()} disabled={busy} className="rounded-xl border border-line px-3 py-2.5 text-xs text-slate-300">
              ম্যানুয়াল Key বদল
            </button>
          </div>
        </form>

        <div className="border-t border-rose-500/30 pt-4 space-y-2">
          <h3 className="text-xs font-semibold text-rose-300">বিপজ্জনক জোন (স্থায়ীভাবে ডিলিট)</h3>

          {deleteStep === 0 && (
            <button
              type="button"
              onClick={() => setDeleteStep(1)}
              className="w-full rounded-xl border border-rose-500/40 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/10"
            >
              প্রজেক্ট ডিলিট করুন
            </button>
          )}

          {deleteStep === 1 && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 space-y-2 text-xs text-rose-200">
              <p>
                আপনি কি আসলেই <b>{project.name}</b> ডিলিট করতে চান? এর সব অর্ডার ও ওয়েবহুক লগ মুছে যাবে এবং <b>আর ফেরত আনা যাবে না</b>। (আসল SMS রেকর্ড নিরাপদ থাকবে।)
              </p>
              <div className="flex gap-2">
                <button type="button" onClick={() => setDeleteStep(2)} className="rounded-lg bg-rose-600 px-3 py-1.5 font-semibold text-white">
                  হ্যাঁ, আমি বুঝতে পেরেছি
                </button>
                <button type="button" onClick={() => setDeleteStep(0)} className="rounded-lg border border-line px-3 py-1.5 text-slate-300">
                  বাতিল
                </button>
              </div>
            </div>
          )}

          {deleteStep === 2 && (
            <div className="rounded-xl border border-rose-500 bg-rose-500/15 p-3 space-y-2 text-xs text-rose-100">
              <p>
                <b>চূড়ান্ত নিশ্চিতকরণ!</b> স্থায়ীভাবে ডিলিট করতে নিচের বক্সে প্রজেক্টের নাম হুবহু লিখুন:{' '}
                <span className="font-mono text-white select-all">{project.name}</span>
              </p>
              <input
                value={confirmName}
                onChange={(e) => setConfirmName(e.target.value)}
                placeholder={project.name}
                className="w-full rounded-lg border border-rose-400/50 bg-obsidian px-3 py-2 text-sm text-white"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy || confirmName.trim() !== project.name}
                  onClick={() => void permanentDelete()}
                  className="flex-1 rounded-lg bg-rose-600 py-2 font-semibold text-white disabled:opacity-40"
                >
                  স্থায়ীভাবে ডিলিট করুন (ফেরত আসবে না)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDeleteStep(0);
                    setConfirmName('');
                  }}
                  className="rounded-lg border border-line px-3 py-2 text-slate-300"
                >
                  বাতিল
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
