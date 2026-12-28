import { useState } from 'react';
import QRCode from 'qrcode';

interface Props {
  totpEnabled: boolean;
  recoveryRemaining: number;
  onChanged: () => Promise<void>;
  onClose: () => void;
}

export default function AdminSecurityModal({ totpEnabled, recoveryRemaining, onChanged, onClose }: Props) {
  const [step, setStep] = useState<'idle' | 'setup' | 'codes' | 'disable'>('idle');
  const [secret, setSecret] = useState('');
  const [qrUrl, setQrUrl] = useState('');
  const [otp, setOtp] = useState('');
  const [password, setPassword] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function startSetup() {
    setError('');
    setBusy(true);
    try {
      const res = await fetch('/admin/2fa/setup', { method: 'POST', credentials: 'include' });
      const json = (await res.json()) as { secret?: string; otpauth_uri?: string; error?: string };
      if (!res.ok || !json.secret || !json.otpauth_uri) {
        setError('2FA সেটআপ শুরু করা যায়নি।');
        return;
      }
      setSecret(json.secret);
      setQrUrl(await QRCode.toDataURL(json.otpauth_uri, { width: 220, margin: 2 }));
      setStep('setup');
    } catch {
      setError('ইন্টারনেট সমস্যা।');
    } finally {
      setBusy(false);
    }
  }

  async function enable2fa(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await fetch('/admin/2fa/enable', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: otp.trim() }),
      });
      const json = (await res.json()) as { recovery_codes?: string[]; error?: string };
      if (!res.ok || !json.recovery_codes) {
        setError('কোডটি সঠিক নয়। Authenticator অ্যাপের নতুন ৬ ডিজিটের কোড দিন।');
        return;
      }
      setRecoveryCodes(json.recovery_codes);
      setOtp('');
      setStep('codes');
      await onChanged();
    } catch {
      setError('ইন্টারনেট সমস্যা।');
    } finally {
      setBusy(false);
    }
  }

  async function disable2fa(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await fetch('/admin/2fa/disable', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password, code: otp.trim() }),
      });
      if (!res.ok) {
        setError('পাসওয়ার্ড অথবা 2FA কোড ভুল।');
        return;
      }
      setPassword('');
      setOtp('');
      await onChanged();
      onClose();
    } catch {
      setError('ইন্টারনেট সমস্যা।');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-md rounded-2xl border border-line bg-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-emeraldAccent">অ্যাডমিন 2FA নিরাপত্তা</h2>
          <button type="button" onClick={onClose} className="text-xs text-slate-400 hover:text-white">
            বন্ধ করুন
          </button>
        </div>

        <p className="text-xs text-slate-400">
          এই টু-ফ্যাক্টর অথেন্টিকেশন শুধুমাত্র অ্যাডমিন প্যানেলে লগইনের জন্য। SMS ফরোয়ার্ডার এতে প্রভাবিত হবে না।
        </p>

        {step === 'idle' && !totpEnabled && (
          <div className="space-y-3">
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
              বর্তমানে 2FA বন্ধ আছে। Google Authenticator / Authy দিয়ে চালু করার পরামর্শ দেওয়া হচ্ছে।
            </div>
            <button
              type="button"
              onClick={() => void startSetup()}
              disabled={busy}
              className="w-full rounded-xl bg-emeraldAccent py-2.5 text-sm font-semibold text-obsidian"
            >
              {busy ? 'প্রস্তুত হচ্ছে...' : '2FA চালু করুন'}
            </button>
          </div>
        )}

        {step === 'idle' && totpEnabled && (
          <div className="space-y-3">
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">
              2FA চালু আছে ✓ · অবশিষ্ট রিকভারি কোড: <b>{recoveryRemaining}</b>
            </div>
            <button
              type="button"
              onClick={() => setStep('disable')}
              className="w-full rounded-xl border border-rose-500/40 py-2.5 text-sm font-medium text-rose-300"
            >
              2FA বন্ধ করুন
            </button>
          </div>
        )}

        {step === 'setup' && (
          <form onSubmit={enable2fa} className="space-y-3">
            {qrUrl && <img src={qrUrl} alt="2FA QR Code" className="mx-auto rounded-xl bg-white p-2" />}
            <div className="rounded-lg border border-line bg-obsidian p-2 text-center font-mono text-xs break-all select-all">
              {secret}
            </div>
            <input
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="৬ ডিজিটের কোড লিখুন"
              inputMode="numeric"
              required
              className="w-full rounded-xl border border-line bg-obsidian px-3 py-2.5 text-center font-mono tracking-widest text-sm"
            />
            {error && <p className="text-xs text-rose-400">{error}</p>}
            <button
              type="submit"
              disabled={busy || otp.length !== 6}
              className="w-full rounded-xl bg-emeraldAccent py-2.5 text-sm font-semibold text-obsidian disabled:opacity-50"
            >
              {busy ? 'যাচাই হচ্ছে...' : 'নিশ্চিত করে চালু করুন'}
            </button>
          </form>
        )}

        {step === 'codes' && (
          <div className="space-y-3">
            <p className="text-xs text-amber-300">
              এই ৮টি রিকভারি কোড নিরাপদ স্থানে সংরক্ষণ করুন। প্রতিটি কোড একবার ব্যবহার করা যাবে।
            </p>
            <div className="grid grid-cols-2 gap-2 rounded-xl border border-line bg-obsidian p-3 font-mono text-xs text-center">
              {recoveryCodes.map((c) => (
                <div key={c} className="rounded bg-card py-1.5">
                  {c}
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void navigator.clipboard?.writeText(recoveryCodes.join('\n'))}
              className="w-full rounded-xl border border-line py-2 text-xs text-slate-200"
            >
              সব কোড কপি করুন
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-full rounded-xl bg-emeraldAccent py-2.5 text-sm font-semibold text-obsidian"
            >
              সংরক্ষণ করেছি, বন্ধ করুন
            </button>
          </div>
        )}

        {step === 'disable' && (
          <form onSubmit={disable2fa} className="space-y-3">
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="অ্যাডমিন পাসওয়ার্ড"
              required
              className="w-full rounded-xl border border-line bg-obsidian px-3 py-2.5 text-sm"
            />
            <input
              value={otp}
              onChange={(e) => setOtp(e.target.value.trim())}
              placeholder="Authenticator কোড বা রিকভারি কোড"
              required
              className="w-full rounded-xl border border-line bg-obsidian px-3 py-2.5 font-mono text-sm"
            />
            {error && <p className="text-xs text-rose-400">{error}</p>}
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-xl bg-rose-600 py-2.5 text-sm font-semibold text-white"
            >
              {busy ? 'বন্ধ হচ্ছে...' : '2FA নিষ্ক্রিয় করুন'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
