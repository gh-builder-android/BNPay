import { useEffect, useRef, useState } from 'react';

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
  methods: Record<MethodId, { number: string; type: string } | null>;
}

function Logo({ src, name, color }: { src: string; name: string; color: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return <span className="text-xl font-bold" style={{ color }}>{name}</span>;
  }
  return <img src={src} alt={name} onError={() => setFailed(true)} className="h-12 max-w-full object-contain" />;
}

export default function PaymentPage({ orderId }: { orderId: string }) {
  const [data, setData] = useState<OrderStatusData | null>(null);
  const [selected, setSelected] = useState<MethodId | null>(null);
  const [trxId, setTrxId] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [copied, setCopied] = useState('');
  const restored = useRef(false);

  async function fetchStatus() {
    try {
      const res = await fetch(`/pay/${orderId}/status`);
      if (!res.ok) {
        setError('অর্ডারটি খুঁজে পাওয়া যায়নি।');
        return;
      }
      const json = (await res.json()) as OrderStatusData;
      setData(json);
      if (!restored.current) {
        restored.current = true;
        if (json.method) setSelected(json.method);
      }
    } catch {
      // network problem: the next poll will try again
    }
  }

  useEffect(() => {
    void fetchStatus();
    const timer = setInterval(() => void fetchStatus(), 4000);
    return () => clearInterval(timer);
  }, [orderId]);

  async function copy(label: string, value: string) {
    await navigator.clipboard.writeText(value);
    setCopied(label);
    setTimeout(() => setCopied(''), 1500);
  }

  async function submit() {
    setError('');
    setSubmitting(true);
    try {
      const res = await fetch(`/pay/${orderId}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method: selected, trx_id: trxId.trim() }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error === 'trx_id_already_used' ? 'এই TrxID আগেই ব্যবহার করা হয়েছে।' : 'TrxID জমা দেওয়া যায়নি।');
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
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-500">
        {error || 'লোড হচ্ছে...'}
      </div>
    );
  }

  const open = data.status === 'pending' || data.status === 'submitted';
  const method = METHODS.find((m) => m.id === selected) ?? null;
  const wallet = method ? data.methods[method.id] : null;
  const copyButton = (label: string, value: string) => (
    <button type="button" onClick={() => void copy(label, value)} className="ml-2 rounded-md bg-black/20 px-3 py-1 text-xs">
      {copied === label ? 'কপি হয়েছে' : 'কপি'}
    </button>
  );

  return (
    <main className="min-h-screen bg-slate-50 text-slate-800 p-4 pb-28">
      <div className="mx-auto w-full max-w-md space-y-4">
        <div className="flex h-14 items-center justify-between rounded-xl bg-white px-4 shadow-sm">
          <button type="button" onClick={() => { setSelected(null); setError(''); }} className="text-slate-500">
            {method && open ? '← ফিরে যান' : ''}
          </button>
          <span className="text-xs text-slate-400">নিরাপদ পেমেন্ট · BNPay</span>
        </div>

        <header className="flex flex-col items-center gap-2 py-2">
          {data.logo_url ? (
            <img src={data.logo_url} alt={data.brand_name} className="h-24 w-24 rounded-full bg-white object-contain p-2 shadow" />
          ) : (
            <div className="flex h-24 w-24 items-center justify-center rounded-full bg-white text-3xl font-bold text-blue-700 shadow">
              {data.brand_name.slice(0, 1).toUpperCase()}
            </div>
          )}
          <h1 className="text-xl font-semibold text-slate-600">{data.brand_name}</h1>
          <p className="text-2xl font-bold">৳{data.amount_bdt}</p>
        </header>

        {data.status === 'paid' && (
          <div className="rounded-xl bg-emerald-50 p-4 text-center text-emerald-700 space-y-2">
            <p className="text-lg font-semibold">পেমেন্ট সফল হয়েছে ✓</p>
            <p className="font-mono text-sm">TrxID: {data.trx_id}</p>
            {data.redirect_url && (
              <a href={data.redirect_url} className="inline-block rounded-lg bg-emerald-600 px-4 py-2 text-sm text-white">
                মার্চেন্ট সাইটে ফিরে যান
              </a>
            )}
          </div>
        )}
        {data.status === 'review' && <p className="rounded-xl bg-amber-50 p-4 text-center text-amber-700">যাচাইয়ের জন্য অপেক্ষমাণ। অ্যাডমিন শীঘ্রই দেখবেন।</p>}
        {data.status === 'expired' && <p className="rounded-xl bg-rose-50 p-4 text-center text-rose-700">এই অর্ডারের সময় শেষ। টাকা পাঠিয়ে থাকলে মার্চেন্টের সাথে যোগাযোগ করুন।</p>}
        {data.status === 'cancelled' && <p className="rounded-xl bg-rose-50 p-4 text-center text-rose-700">অর্ডারটি বাতিল করা হয়েছে।</p>}

        {open && !method && (
          <>
            <div className="rounded-lg bg-blue-700 py-3 text-center text-white">মোবাইল ব্যাংকিং</div>
            <div className="grid grid-cols-2 gap-4">
              {METHODS.filter((m) => data.methods[m.id]).map((m) => (
                <button key={m.id} type="button" onClick={() => setSelected(m.id)} className="flex h-24 items-center justify-center rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
                  <Logo src={m.logo} name={m.name} color={m.color} />
                </button>
              ))}
            </div>
          </>
        )}

        {open && method && wallet && (
          <>
            <div className="flex h-24 items-center justify-center rounded-2xl border border-slate-200 bg-white">
              <Logo key={method.id} src={method.logo} name={method.name} color={method.color} />
            </div>
            <section className="rounded-xl p-4 text-white" style={{ backgroundColor: method.color }}>
              <h2 className="mb-3 text-center text-lg font-semibold">ট্রানজেকশন আইডি দিন</h2>
              <input
                value={trxId}
                onChange={(e) => setTrxId(e.target.value.toUpperCase())}
                placeholder="ট্রানজেকশন আইডি"
                className="w-full rounded-lg bg-white px-3 py-3 font-mono text-slate-800 outline-none"
              />
              <ul className="mt-3 list-disc divide-y divide-white/20 pl-5 text-sm [&>li]:py-3">
                <li>{method.ussd} ডায়াল করুন অথবা {method.name} অ্যাপ খুলুন।</li>
                <li>Send Money বেছে নিন।</li>
                <li>এই নম্বরে টাকা পাঠান: <b className="text-yellow-300">{wallet.number}</b>{copyButton('num', wallet.number)}</li>
                <li>টাকার পরিমাণ: <b className="text-yellow-300">{data.amount_bdt}</b>{copyButton('amt', data.amount_bdt)}</li>
                <li>পাওয়া TrxID উপরে লিখে ভেরিফাই চাপুন।</li>
              </ul>
            </section>
            {error && <p className="text-center text-sm text-rose-600">{error}</p>}
            {data.status === 'submitted' && <p className="text-center text-sm text-emerald-700">TrxID জমা হয়েছে। SMS মিললেই সফল দেখাবে।</p>}
          </>
        )}

        <p className="text-center text-[11px] text-slate-400">এই পেজে কখনো আপনার PIN বা OTP চাওয়া হবে না।</p>
      </div>

      {open && method && wallet && (
        <div className="fixed inset-x-0 bottom-0 bg-slate-50 p-4">
          <button
            type="button"
            onClick={() => void submit()}
            disabled={submitting || trxId.trim().length < 6}
            className="mx-auto block w-full max-w-md rounded-xl py-4 text-lg font-semibold text-white disabled:opacity-50"
            style={{ backgroundColor: method.color }}
          >
            {submitting ? 'যাচাই হচ্ছে...' : 'ভেরিফাই'}
          </button>
        </div>
      )}
    </main>
  );
}
