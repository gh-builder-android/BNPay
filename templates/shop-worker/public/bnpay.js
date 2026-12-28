// Embeddable BNPay button helper for any website (safe with defer/async/module)
// Usage: <script src="https://your-shop.workers.dev/bnpay.js" data-api="https://your-shop.workers.dev"></script>
//        <button data-bnpay-amount="250.00" data-bnpay-ref="ORDER-101">পেমেন্ট করুন</button>
(function () {
  function resolveBaseUrl() {
    if (document.currentScript && document.currentScript.dataset && document.currentScript.dataset.api) {
      return document.currentScript.dataset.api.replace(/\/+$/, '');
    }
    if (document.currentScript && document.currentScript.src) {
      try {
        return new URL(document.currentScript.src).origin;
      } catch (_e) {}
    }
    const scripts = document.querySelectorAll('script[src*="bnpay.js"]');
    if (scripts.length > 0) {
      const last = scripts[scripts.length - 1];
      if (last.dataset && last.dataset.api) return last.dataset.api.replace(/\/+$/, '');
      try {
        return new URL(last.src).origin;
      } catch (_e) {}
    }
    return window.location.origin;
  }

  const API_BASE = resolveBaseUrl();

  async function startPayment(button) {
    const amount = button.getAttribute('data-bnpay-amount') || '';
    const ref = button.getAttribute('data-bnpay-ref') || 'REF-' + Date.now();
    const method = button.getAttribute('data-bnpay-method') || '';
    const redirectUrl = button.getAttribute('data-bnpay-redirect') || window.location.href;
    if (!amount) return;

    const originalText = button.textContent;
    button.disabled = true;
    button.textContent = 'অপেক্ষা করুন...';

    try {
      const res = await fetch(API_BASE + '/buy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: amount,
          external_ref: ref,
          method: method || undefined,
          redirect_url: redirectUrl.startsWith('https://') ? redirectUrl : undefined,
        }),
      });
      const data = await res.json();
      if (res.ok && data.pay_url) {
        window.location.href = data.pay_url;
      } else {
        alert('পেমেন্ট শুরু করা যায়নি: ' + (data.error || 'অজানা ত্রুটি'));
      }
    } catch (_err) {
      alert('ইন্টারনেট সমস্যা। আবার চেষ্টা করুন।');
    } finally {
      button.disabled = false;
      button.textContent = originalText;
    }
  }

  document.addEventListener('click', function (ev) {
    const target = ev.target && ev.target.closest ? ev.target.closest('[data-bnpay-amount]') : null;
    if (!target) return;
    ev.preventDefault();
    void startPayment(target);
  });
})();
