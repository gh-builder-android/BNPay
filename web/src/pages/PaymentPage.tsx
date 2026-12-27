import { useEffect, useState } from 'react';

interface OrderStatusData {
  id: string;
  brand_name: string;
  logo_url: string | null;
  amount_poisha: number;
  amount_bdt: string;
  method: 'bkash' | 'nagad' | null;
  status: 'pending' | 'submitted' | 'paid' | 'review' | 'expired' | 'cancelled';
  trx_id: string | null;
  redirect_url: string | null;
  expires_at: number;
  methods: {
    bkash: { number: string; type: string } | null;
    nagad: { number: string; type: string } | null;
  };
}

export default function PaymentPage({ orderId }: { orderId: string }) {
  const [data, setData] = useState<OrderStatusData | null>(null);
  const [method, setMethod] = useState<'bkash' | 'nagad'>('bkash');
  const [trxId, setTrxId] = useState('');
  const [phone, setPhone] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [copied, setCopied] = useState('');

  async function fetchStatus() {
    const res = await fetch(`/pay/${orderId}/status`);
    if (!res.ok) {
      setError('অর্ডারটি খুঁজে পাওয়া যায়নি।');
      return;
    }
    const json = (await res.json()) as OrderStatusData;
    setData(json);
    if (json.method) {
      setMethod(json.method);
    } else if (!json.methods.bkash && json.methods.nagad) {
      setMethod('nagad');
    }
  }

  useEffect(() => {
    void fetchStatus();
    const timer = setInterval(() => {
      void fetchStatus();
    }, 4000);
    return () => clearInterval(timer);
  }, [orderId]);

  async function handleCopy(label: string, value: string) {
    await navigator.clipboard.writeText(value);
    setCopied(label);
    setTimeout(() => setCopied(''), 1500);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await fetch(`/pay/${orderId}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method, trx_id: trxId.trim(), customer_phone: phone.trim() || undefined }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error === 'trx_id_already_used' ? 'এই TrxID আগেই ব্যবহার করা হয়েছে।' : 'TrxID জমা দেওয়া যায়নি।');
      } else {
        await fetchStatus();
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (!data) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="text-slate-400">{error || 'লোড হচ্ছে...'}</div>
      </div>
    );
  }

  const wallet = data.methods[method];

  return (
    <main className="min-h-screen flex items-center justify-center p-4 bg-obsidian">
      <div className="w-full max-w-md rounded-2xl border border-line bg-card p-6 shadow-2xl space-y-5">
        {/* Merchant branding (per-project with global fallback) */}
        <header className="flex items-center gap-3 border-b border-line pb-4">
          {data.logo_url ? (
            <img src={data.logo_url} alt={data.brand_name} className="h-11 w-11 rounded-xl object-cover border border-line" />
          ) : (
            <div className="h-11 w-11 rounded-xl bg-emeraldAccent/15 text-emeraldAccent flex items-center justify-center font-bold text-lg">
              {data.brand_name.slice(0, 1).toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <h1 className="font-semibold text-lg truncate">{data.brand_name}</h1>
            <p className="text-xs text-slate-400">নিরাপদ পেমেন্ট চেকআউট · BNPay</p>
          </div>
          <div className="ml-auto text-right">
            <div className="text-xs text-slate-400">মোট</div>
            <div className="font-mono font-semibold text-emeraldAccent text-lg">৳{data.amount_bdt}</div>
          </div>
        </header>

        {data.status === 'paid' && (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-center space-y-2">
            <div className="text-emerald-400 font-semibold text-lg">পেমেন্ট সফল হয়েছে ✓</div>
            <p className="text-sm text-slate-300 font-mono">TrxID: {data.trx_id}</p>
            {data.redirect_url && (
              <a
                href={data.redirect_url}
                className="inline-block mt-2 rounded-lg bg-emeraldAccent px-4 py-2 text-sm font-semibold text-obsidian"
              >
                মার্চেন্ট সাইটে ফিরে যান
              </a>
            )}
          </div>
        )}

        {data.status === 'review' && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-center space-y-1">
            <div className="text-amber-300 font-semibold">যাচাইয়ের জন্য অপেক্ষমাণ</div>
            <p className="text-xs text-slate-300">অ্যাডমিন আপনার TrxID ও টাকার পরিমাণ দ্রুত যাচাই করবেন।</p>
          </div>
        )}

        {data.status === 'expired' && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-center text-rose-300 font-medium">
            অর্ডারটির মেয়াদ শেষ হয়ে গেছে। নতুন করে অর্ডার করুন।
          </div>
        )}

        {(data.status === 'pending' || data.status === 'submitted') && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setMethod('bkash')}
                disabled={!data.methods.bkash}
                className={`rounded-xl border p-3 text-sm font-semibold transition ${
                  method === 'bkash' ? 'border-pink-500 bg-pink-500/10 text-pink-300' : 'border-line text-slate-400'
                }`}
              >
                বিকাশ (bKash)
              </button>
              <button
                type="button"
                onClick={() => setMethod('nagad')}
                disabled={!data.methods.nagad}
                className={`rounded-xl border p-3 text-sm font-semibold transition ${
                  method === 'nagad' ? 'border-orange-500 bg-orange-500/10 text-orange-300' : 'border-line text-slate-400'
                }`}
              >
                নগদ (NAGAD)
              </button>
            </div>

            {wallet ? (
              <div className="rounded-xl border border-line bg-obsidian/70 p-4 space-y-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs text-slate-400">{method === 'bkash' ? 'বিকাশ' : 'নগদ'} নম্বর ({wallet.type})</div>
                    <div className="font-mono text-base font-semibold">{wallet.number}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopy('num', wallet.number)}
                    className="rounded-lg border border-line px-3 py-1.5 text-xs hover:bg-slate-800"
                  >
                    {copied === 'num' ? 'কপি হয়েছে' : 'কপি'}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-line pt-3">
                  <div>
                    <div className="text-xs text-slate-400">পাঠানোর সঠিক পরিমাণ</div>
                    <div className="font-mono text-base font-semibold text-emeraldAccent">৳{data.amount_bdt}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopy('amt', data.amount_bdt)}
                    className="rounded-lg border border-line px-3 py-1.5 text-xs hover:bg-slate-800"
                  >
                    {copied === 'amt' ? 'কপি হয়েছে' : 'কপি'}
                  </button>
                </div>

                <ol className="list-decimal list-inside text-xs text-slate-300 space-y-1 border-t border-line pt-3">
                  <li>আপনার নিজের {method === 'bkash' ? 'বিকাশ' : 'নগদ'} অ্যাপ খুলুন।</li>
                  <li>উপরের নম্বরে ঠিক <strong>৳{data.amount_bdt}</strong> Send Money করুন।</li>
                  <li>পাওয়ার SMS থেকে Transaction ID (TrxID) কপি করে নিচে দিন।</li>
                </ol>
              </div>
            ) : (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                এই পেমেন্ট মাধ্যমটি এখনো কনফিগার করা হয়নি।
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Transaction ID (TrxID)</label>
                <input
                  value={trxId}
                  onChange={(e) => setTrxId(e.target.value.toUpperCase())}
                  required
                  placeholder="যেমন: AB12CD34EF"
                  className="w-full rounded-xl border border-line bg-obsidian px-3 py-2.5 font-mono text-sm focus:border-emeraldAccent focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">আপনার মোবাইল নম্বর (ঐচ্ছিক)</label>
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="01XXXXXXXXX"
                  className="w-full rounded-xl border border-line bg-obsidian px-3 py-2.5 text-sm focus:border-emeraldAccent focus:outline-none"
                />
              </div>
              {error && <p className="text-xs text-rose-400">{error}</p>}
              {data.status === 'submitted' && (
                <p className="text-xs text-emerald-300">TrxID জমা হয়েছে — SMS মিললেই স্বয়ংক্রিয়ভাবে সফল দেখাবে।</p>
              )}
              <button
                type="submit"
                disabled={submitting || !wallet}
                className="w-full rounded-xl bg-emeraldAccent py-3 text-sm font-semibold text-obsidian disabled:opacity-50"
              >
                {submitting ? 'যাচাই হচ্ছে...' : 'TrxID জমা দিন ও যাচাই করুন'}
              </button>
            </form>
          </>
        )}

        <p className="text-[11px] text-center text-slate-500">
          সতর্কতা: এই পেজে কখনোই আপনার বিকাশ বা নগদ পিন অথবা OTP চাইবে না।
        </p>
      </div>
    </main>
  );
}
