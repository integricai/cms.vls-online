import { Navigate, useSearchParams } from 'react-router-dom';
import DashboardTab from './DashboardTab';
import ReportsTab from './ReportsTab';
import TransactionsTab from './TransactionsTab';

type SalesTabId = 'dashboard' | 'transactions' | 'reports';

const TABS: Array<{ id: SalesTabId; label: string }> = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'transactions', label: 'Transactions' },
  { id: 'reports', label: 'Reports' },
];

const MOVED_TABS: Record<string, string> = {
  'custom-offer': '/payments?tab=custom-offer',
  'retake-codes': '/payments?tab=single-course',
  banners: '/payments?tab=banners',
};

export default function Sales() {
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get('tab');
  if (requested && MOVED_TABS[requested]) {
    return <Navigate to={MOVED_TABS[requested]} replace />;
  }

  // ?tab=sales is the old name of the Transactions tab; old links still land there.
  const tab: SalesTabId = requested === 'transactions' || requested === 'sales'
    ? 'transactions'
    : requested === 'reports'
      ? 'reports'
      : 'dashboard';

  function setTab(next: SalesTabId) {
    const params = new URLSearchParams();
    if (next !== 'dashboard') params.set('tab', next);
    setSearchParams(params, { replace: true });
  }

  return (
    <div className="h-full overflow-auto bg-slate-50 text-slate-900">
      <div className="flex flex-col gap-[18px] px-7 pb-10 pt-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="m-0 text-2xl font-bold">Sales</h1>
          <nav aria-label="Sales sections" className="flex gap-1 rounded-[10px] bg-slate-200 p-1">
            {TABS.map(item => (
              <button
                key={item.id}
                type="button"
                aria-current={tab === item.id ? 'page' : undefined}
                onClick={() => setTab(item.id)}
                className={`rounded-[7px] px-3.5 py-[7px] text-[13.5px] font-semibold transition ${
                  tab === item.id
                    ? 'bg-white text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.12)]'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>
        </div>
        {tab === 'dashboard' ? <DashboardTab /> : null}
        {tab === 'transactions' ? <TransactionsTab /> : null}
        {tab === 'reports' ? <div className="-mx-7 -mb-10"><ReportsTab /></div> : null}
      </div>
    </div>
  );
}
