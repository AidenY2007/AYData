export default function StatCard({ label, value, sub, className = '' }) {
  return (
    <div className={`rounded-xl border border-border bg-surface p-6 ${className}`}>
      <div className="text-xs font-medium uppercase tracking-wide text-text-muted">{label}</div>
      <div className="mt-2 text-3xl font-semibold tracking-tight">{value}</div>
      {sub && <div className="mt-1 text-sm text-text-muted">{sub}</div>}
    </div>
  )
}
