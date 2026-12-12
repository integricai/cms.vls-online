import TutorsTab from './TutorsTab';

export default function TutorsPage() {
  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-slate-200 bg-white px-6 py-4">
        <h1 className="text-lg font-bold text-slate-800">Tutors</h1>
        <p className="mt-0.5 text-xs text-slate-500">
          Manage tutors, their qualification, subjects and assigned courses.
        </p>
      </div>
      <div className="flex-1 overflow-auto">
        <TutorsTab />
      </div>
    </div>
  );
}
