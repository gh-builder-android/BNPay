import AdminPage from './pages/AdminPage';
import PaymentPage from './pages/PaymentPage';

export default function App() {
  const path = window.location.pathname;
  const payMatch = path.match(/^\/pay\/(ord_[a-f0-9]+)\/?$/i);

  if (payMatch) {
    return <PaymentPage orderId={payMatch[1]} />;
  }

  return <AdminPage />;
}
