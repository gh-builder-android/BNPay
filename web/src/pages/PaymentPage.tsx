import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

type MethodId = 'bkash' | 'nagad';

// Add a logo here: put the image in web/public/logos/ with the same file name.
const METHODS: { id: MethodId; name: string; logo: string; color: string; ussd: string }[] = [
  { id: 'bkash', name: 'বিকাশ', logo: '/logos/bkash.png', color: '#E2136E', ussd: '*247#' },
  { id: 'nagad', name: 'নগদ', logo: '/logos/nagad.png', color: '#E31B23', ussd: '*167#' },
];

interface OrderStatusData {
  brand_name: string;
  logo_url: string | null;
  amount_bdt: string;
  method: MethodId | null;
  status: 'pending' | 'submitted' | 'paid' | 'review' | 'expired' | 'cancelled';
  trx_id: string | null;
  redirect_url: string | null;
  expires_at?: number;
  server_time?: number;
  forwarder_online?: boolean;
  methods: Record<MethodId, { number: string; type: string } | null>;
}

const TERMINAL_STATUSES = new Set<OrderStatusData['status']>(['paid', 'expired', 'cancelled']);

function Logo({ src, name, color }: { src: string; name: string; color: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span className="text-xl font-bold" style={{ color }}>
        {name}
      </span>
    );
  }
  return <img src={src} alt={name} onError={() => setFailed(true)} className="h-12 max-w-full object-contain" />;
}

function getActionLabel(walletType: string): { en: string; bn: string } {
  const t = walletType.trim().toLowerCase();
  if (t.includes('merchant')) return { en: 'Payment', bn: 'পেমেন্ট' };
  if (t.includes('agent')) return { en: 'Cash Out', bn: 'ক্যাশ আউট' };
  return { en: 'Send Money', bn: 'সেন্ড মানি' };
}

function formatCountdown(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function PaymentPage({ orderId }: { orderId: string }) {
  const [data, setData] = useState<OrderStatusData | null>(null);
  const [selected, setSelected] = useState<MethodId | null>(null);
  const [trxId, setTrxId] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [copied, setCopied] = useState('');
  const [clockOffsetSec, setClockOffsetSec] = useState(0);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const [redirectCountdown, setRedirectCountdown] = useState<number | null>(null);
  const restored = useRef(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPolling = useCallback(() => {
    if (pollRef.current !== null) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch(`/pay/${orderId}/status`);
      if (!res.ok) {
        setError('অর্ডারটি খুঁজে পাওয়া যায়নি।');
        stopPolling();
        return;
      }
      const json = (await res.json()) as OrderStatusData;
      setData(json);
      if (typeof json.server_time === 'number') {
        setClockOffsetSec(json.server_time - Math.floor(Date.now() / 1000));
      }
      if (!restored.current) {
        restored.current = true;
        if (json.method && json.methods[json.method]) {
          setSelected(json.method);
        } else {
          const available = METHODS.filter((m) => json.methods[m.id]);
          if (available.length === 1) {
            setSelected(available[0].id);
          }
        }
      }
      if (TERMINAL_STATUSES.has(json.status)) {
        stopPolling();
      }
    } catch {
      // network problem: the next poll will try again
    }
  }, [orderId, stopPolling]);

  useEffect(() => {
    void fetchStatus();
    pollRef.current = setInterval(() => void fetchStatus(), 4000);
    return () => stopPolling();
  }, [fetchStatus, stopPolling]);

  // Live 1-second timer for order expiry countdown
  useEffect(() => {
    const t = setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);

  // Auto-redirect countdown once paid with a valid redirect_url
  useEffect(() => {
    if (data?.status === 'paid' && data.redirect_url) {
      setRedirectCountdown(5);
      const t = setInterval(() => {
        setRedirectCountdown((prev) => {
          if (prev === null) return null;
          if (prev <= 1) {
            clearInterval(t);
            window.location.href = data.redirect_url!;
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
      return () => clearInterval(t);
    }
    setRedirectCountdown(null);
    return undefined;
  }, [data?.status, data?.redirect_url]);

  const availableMethods = useMemo(
    () => (data ? METHODS.filter((m) => data.methods[m.id]) : []),
    [data]
  );

  async function copy(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      setTimeout(() => setCopied(''), 1800);
    } catch {
      // Fallback for older mobile WebViews / non-secure contexts
      try {
        const area = document.createElement('textarea');
        area.value = value;
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        document.execCommand('copy');
        document.body.removeChild(area);
        setCopied(label);
        setTimeout(() => setCopied(''), 1800);
      } catch {
        setError('কপি করা যায়নি, নম্বরটি ম্যানুয়ালি কপি করুন।');
      }
    }
  }

  async function submit(e?: React.FormEvent) {
    e?.preventDefault();
    if (!selected || trxId.trim().length < 6 || submitting) return;
    setError('');
    setSubmitting(true);
    try {
      const referrer =
        typeof document.referrer === 'string' && document.referrer.startsWith('https://')
          ? document.referrer
          : '';
      const res = await fetch(`/pay/${orderId}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          method: selected,
          trx_id: trxId.trim(),
          referrer: referrer || undefined,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        if (json.error === 'trx_id_already_used') {
          setError('এই TrxID আগেই ব্যবহার করা হয়েছে।');
        } else if (json.error === 'order_expired') {
          setError('এই অর্ডারের সময় শেষ হয়ে গেছে।');
        } else if (json.error === 'method_disabled_for_project') {
          setError('এই প্রজেক্টে নির্বাচিত পেমেন্ট মাধ্যমটি বন্ধ রয়েছে।');
        } else if (json.error === 'rate_limited') {
          setError('অনেকবার চেষ্টা হয়েছে, ১ মিনিট পর আবার চেষ্টা করুন।');
        } else {
          setError('TrxID জমা দেওয়া যায়নি। সঠিক TrxID দিয়ে আবার চেষ্টা করুন।');
        }
      } else {
        await fetchStatus();
      }
    } catch {
      setError('ইন্টারনেট সমস্যা। আবার চেষ্টা করুন।');
    } finally {
      setSubmitting(false);
    }
  }

  if (!data) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-500 p-4 text-center">
        {error || 'লোড হচ্ছে...'}
      </div>
    );
  }

  const open = data.status === 'pending' || data.status === 'submitted';
  const method = METHODS.find((m) => m.id === selected) ?? null;
  const wallet = method ? data.methods[method.id] : null;
  const remainingSec = data.expires_at ? data.expires_at - (nowSec + clockOffsetSec) : null;
  const canGoBackToSelector = open && method && availableMethods.length > 1;
  const action = wallet ? getActionLabel(wallet.type) : { en: 'Send Money', bn: 'সেন্ড মানি' };

  const copyButton = (label: string, value: string) => (
    <button
      type="button"
      onClick={() => void copy(label, value)}
      className="ml-2 rounded-md bg-black/20 px-3 py-1 text-xs font-medium hover:bg-black/30 active:scale-95 transition"
    >
      {copied === label ? 'কপি হয়েছে ✓' : 'কপি'}
    </button>
  );

  return (
    <main className="min-h-screen bg-slate-50 text-slate-800 p-4 pb-28">
      <div className="mx-auto w-full max-w-md space-y-4">
        <div className="flex h-14 items-center justify-between rounded-xl bg-white px-4 shadow-sm">
          {canGoBackToSelector ? (
            <button
              type="button"
              onClick={() => {
                setSelected(null);
                setError('');
              }}
              className="text-sm font-medium text-slate-600 hover:text-slate-900"
            >
              ← ফিরে যান
            </button>
          ) : (
            <span className="text-xs font-medium text-emerald-600">● নিরাপদ চেকআউট</span>
          )}
          <div className="flex items-center gap-2">
            {open && remainingSec !== null && (
              <span
                className={`rounded-full px-2.5 py-0.5 font-mono text-xs font-semibold ${
                  remainingSec <= 120 ? 'bg-rose-100 text-rose-700' : 'bg-slate-100 text-slate-700'
                }`}
              >
                {formatCountdown(remainingSec)}
              </span>
            )}
            <span className="text-xs text-slate-400">BNPay</span>
          </div>
        </div>

        <header className="flex flex-col items-center gap-2 py-2">
          {data.logo_url ? (
            <img
              src={data.logo_url}
              alt={data.brand_name}
              className="h-24 w-24 rounded-full bg-white object-contain p-2 shadow"
            />
          ) : (
            <div className="flex h-24 w-24 items-center justify-center rounded-full bg-white text-3xl font-bold text-blue-700 shadow">
              {data.brand_name.slice(0, 1).toUpperCase()}
            </div>
          )}
          <h1 className="text-xl font-semibold text-slate-600">{data.brand_name}</h1>
          <p className="text-3xl font-bold tracking-tight">৳{data.amount_bdt}</p>
        </header>

        {open && data.forwarder_online === false && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-center text-xs text-amber-800">
            পেমেন্ট ভেরিফিকেশন ফোনে সাময়িক সংযোগ বিলম্ব হচ্ছে। আপনি নিরাপদে TrxID জমা দিয়ে রাখুন — সংযোগ ফিরলেই স্বয়ংক্রিয়ভাবে নিশ্চিত হবে।
          </div>
        )}

        {data.status === 'paid' && (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-center text-emerald-800 space-y-3 shadow-sm">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-600 text-2xl text-white">
              ✓
            </div>
            <p className="text-xl font-bold">পেমেন্ট সফল হয়েছে!</p>
            <p className="font-mono text-sm bg-white/80 rounded-lg py-2 px-3 inline-block">
              TrxID: {data.trx_id}
            </p>
            {data.redirect_url ? (
              <div className="space-y-2 pt-1">
                <p className="text-xs text-emerald-700">
                  {redirectCountdown !== null && redirectCountdown > 0
                    ? `${redirectCountdown} সেকেন্ডের মধ্যে আপনাকে মূল সাইটে ফিরিয়ে নেওয়া হবে...`
                    : 'মূল সাইটে ফিরিয়ে নেওয়া হচ্ছে...'}
                </p>
                <a
                  href={data.redirect_url}
                  className="inline-block rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
                >
                  এখনই ফিরে যান
                </a>
              </div>
            ) : (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => {
                    if (window.history.length > 1) window.history.back();
                  }}
                  className="rounded-xl border border-emerald-600/30 bg-white px-5 py-2 text-sm font-semibold text-emerald-700 hover:bg-emerald-100"
                >
                  পূর্বের পেজে ফিরে যান
                </button>
              </div>
            )}
          </div>
        )}

        {data.status === 'review' && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-center text-amber-800 space-y-1">
            <p className="font-semibold">যাচাইয়ের জন্য অপেক্ষমাণ</p>
            <p className="text-xs">অ্যাডমিন শীঘ্রই আপনার পেমেন্টটি পর্যালোচনা করবেন।</p>
          </div>
        )}
        {data.status === 'expired' && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-center text-rose-700 space-y-1">
            <p className="font-semibold">এই অর্ডারের সময় শেষ</p>
            <p className="text-xs">ইতিমধ্যে টাকা পাঠিয়ে থাকলে আপনার TrxID সহ মার্চেন্টের সাথে যোগাযোগ করুন।</p>
          </div>
        )}
        {data.status === 'cancelled' && (
          <p className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-center text-rose-700">
            অর্ডারটি বাতিল করা হয়েছে।
          </p>
        )}

        {open && !method && (
          <>
            <div className="rounded-lg bg-blue-700 py-3 text-center text-sm font-semibold text-white">
              মোবাইল ব্যাংকিং নির্বাচন করুন
            </div>
            {availableMethods.length === 0 ? (
              <p className="rounded-xl bg-white p-4 text-center text-sm text-slate-500 shadow-sm">
                এই মুহূর্তে কোনো পেমেন্ট মাধ্যম চালু নেই।
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-4">
                {availableMethods.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSelected(m.id)}
                    className="flex h-24 items-center justify-center rounded-xl border border-slate-200 bg-white p-3 shadow-sm hover:border-slate-400 active:scale-[0.98] transition"
                  >
                    <Logo src={m.logo} name={m.name} color={m.color} />
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {open && method && wallet && (
          <form id="bnpay-trx-form" onSubmit={submit} className="space-y-4">
            <div className="flex h-24 items-center justify-center rounded-2xl border border-slate-200 bg-white shadow-sm">
              <Logo key={method.id} src={method.logo} name={method.name} color={method.color} />
            </div>

            {data.status === 'submitted' && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-emerald-800 flex items-center gap-3">
                <span className="inline-block h-4 w-4 rounded-full border-2 border-emerald-600 border-t-transparent animate-spin shrink-0" />
                <div className="text-xs leading-relaxed">
                  <p className="font-semibold">TrxID ({data.trx_id}) জমা হয়েছে — SMS মিলিয়ে দেখা হচ্ছে...</p>
                  <p className="text-emerald-700">এই পেজটি খোলা রাখুন, সাধারণত কয়েক সেকেন্ডেই নিশ্চিত হয়।</p>
                </div>
              </div>
            )}

            <section className="rounded-xl p-4 text-white shadow-sm" style={{ backgroundColor: method.color }}>
              <h2 className="mb-3 text-center text-lg font-semibold">ট্রানজেকশন আইডি দিন</h2>
              <input
                value={trxId}
                onChange={(e) => setTrxId(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                placeholder="উদাহরণ: AB12CD34EF"
                autoComplete="off"
                autoCapitalize="characters"
                maxLength={20}
                className="w-full rounded-lg bg-white px-3 py-3 font-mono text-base text-slate-800 outline-none focus:ring-2 focus:ring-yellow-300"
              />
              <ul className="mt-3 list-disc divide-y divide-white/20 pl-5 text-sm [&>li]:py-3">
                <li>
                  {method.ussd} ডায়াল করুন অথবা {method.name} অ্যাপ খুলুন।
                </li>
                <li>
                  <b>{action.en}</b> ({action.bn}) বেছে নিন।
                </li>
                <li>
                  এই নম্বরে ({wallet.type}) টাকা পাঠান:{' '}
                  <b className="font-mono text-yellow-300">{wallet.number}</b>
                  {copyButton('num', wallet.number)}
                </li>
                <li>
                  টাকার পরিমাণ: <b className="font-mono text-yellow-300">৳{data.amount_bdt}</b>
                  {copyButton('amt', data.amount_bdt)}
                </li>
                <li>পাওয়া TrxID উপরে লিখে ভেরিফাই চাপুন।</li>
              </ul>
            </section>
            {error && <p className="text-center text-sm font-medium text-rose-600">{error}</p>}
          </form>
        )}

        <p className="text-center text-[11px] text-slate-400">
          এই পেজে কখনো আপনার PIN বা OTP চাওয়া হবে না।
        </p>
      </div>

      {open && method && wallet && (
        <div className="fixed inset-x-0 bottom-0 bg-slate-50/95 backdrop-blur p-4 border-t border-slate-200/70">
          <button
            type="submit"
            form="bnpay-trx-form"
            disabled={submitting || trxId.trim().length < 6}
            className="mx-auto block w-full max-w-md rounded-xl py-4 text-lg font-semibold text-white shadow-sm disabled:opacity-50 transition"
            style={{ backgroundColor: method.color }}
          >
            {submitting ? 'যাচাই হচ্ছে...' : data.status === 'submitted' ? 'আবার যাচাই করুন' : 'ভেরিফাই'}
          </button>
        </div>
      )}
    </main>
  );
}
