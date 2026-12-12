import { useSearchParams } from 'react-router-dom';
import PageTabs from '../../components/PageTabs';
import WebinarsListTab from './WebinarsListTab';
import WebinarEditTab from './WebinarEditTab';
import RegistrationsTab from './RegistrationsTab';

type WebinarTabId = 'list' | 'edit' | 'registrations';

export type OpenTab = (tab: WebinarTabId, id?: number | null) => void;

export default function Webinars() {
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get('tab');
  const tab: WebinarTabId = requested === 'edit' || requested === 'registrations' ? requested : 'list';
  const rawId = Number(searchParams.get('id'));
  const id = Number.isInteger(rawId) && rawId > 0 ? rawId : null;

  const open: OpenTab = (next, nextId) => {
    const params = new URLSearchParams();
    if (next !== 'list') params.set('tab', next);
    const keepId = nextId === undefined ? id : nextId;
    if (next !== 'list' && keepId) params.set('id', String(keepId));
    setSearchParams(params, { replace: false });
  };

  return (
    <div className="flex h-full flex-col">
      <PageTabs
        tabs={[
          { id: 'list', label: 'Webinars' },
          { id: 'edit', label: id ? 'Edit webinar' : 'Create webinar' },
          { id: 'registrations', label: 'Registrations' },
        ]}
        value={tab}
        onChange={next => open(next as WebinarTabId)}
      />
      <div className="min-h-0 flex-1 overflow-y-auto bg-slate-50">
        {tab === 'list' ? <WebinarsListTab open={open} /> : null}
        {tab === 'edit' ? <WebinarEditTab key={id ?? 'new'} id={id} open={open} /> : null}
        {tab === 'registrations' ? <RegistrationsTab key={id ?? 'none'} id={id} open={open} /> : null}
      </div>
    </div>
  );
}
