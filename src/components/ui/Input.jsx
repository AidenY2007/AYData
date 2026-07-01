export default function Input({ label, className = '', id, ...props }) {
  return (
    <label className="flex flex-col gap-1.5 text-left" htmlFor={id}>
      {label && <span className="text-xs font-medium text-text-muted">{label}</span>}
      <input
        id={id}
        className={`rounded-lg border border-border bg-bg px-3.5 py-2.5 text-sm text-text placeholder:text-text-muted/60 outline-none focus:border-accent transition-colors ${className}`}
        {...props}
      />
    </label>
  )
}
