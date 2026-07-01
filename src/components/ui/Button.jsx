const variants = {
  primary: 'bg-accent hover:bg-accent-hover text-white',
  secondary: 'bg-surface hover:bg-surface-hover text-text border border-border',
  danger: 'bg-danger/10 hover:bg-danger/20 text-danger border border-danger/40',
  ghost: 'bg-transparent hover:bg-surface text-text-muted hover:text-text',
}

export default function Button({
  variant = 'primary',
  className = '',
  disabled = false,
  children,
  ...props
}) {
  return (
    <button
      disabled={disabled}
      className={`inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${variants[variant]} ${className}`}
      {...props}
    >
      {children}
    </button>
  )
}
