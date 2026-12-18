import { forwardRef, useId, type ButtonHTMLAttributes } from 'react';
import { toast } from '@/store/toast';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  /**
   * Why the button is locked (UI states, 2026-12-18). Shown on hover, read by
   * screen readers, and shown as a message when the locked button is tapped,
   * so nobody is left guessing on a phone.
   */
  disabledReason?: string;
}

const base = 'inline-flex items-center justify-center gap-2 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50';

// Primary uses the fill token: white text passes 4.5:1 in light AND dark
// (brand-600 is a light teal in dark mode — design review 2026-12).
const variants = {
  primary: 'bg-[var(--sb-primary-fill)] text-white hover:bg-[var(--sb-primary-fill-hover)] active:bg-brand-800',
  secondary: 'border border-border-strong text-ink-primary bg-surface-card hover:bg-surface-subtle',
  ghost: 'text-ink-secondary hover:bg-surface-muted hover:text-ink-primary',
  danger: 'bg-danger-500 text-white hover:bg-danger-600',
};

const sizes = {
  sm: 'h-8 rounded-pill px-3 text-sm',
  md: 'h-10 rounded-pill px-5 text-sm',
  lg: 'h-11 rounded-pill px-6 text-base',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = 'primary', size = 'md', loading, children, disabled, disabledReason, className = '', ...rest }, ref) => {
    const reasonId = useId();
    const btn = (
    <button
      ref={ref}
      disabled={disabled || loading}
      aria-describedby={disabled && disabledReason ? reasonId : rest['aria-describedby']}
      className={`${base} ${variants[variant]} ${sizes[size]} ${className}`}
      {...rest}
    >
      {loading && (
        <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
        </svg>
      )}
      {children}
    </button>
    );
    if (!disabled || !disabledReason) return btn;
    // A disabled button gets no clicks or hover, so the wrapper carries them.
    return (
      <span className="sb-locked-wrap" title={disabledReason} onClick={() => toast.info(disabledReason)}>
        {btn}
        <span id={reasonId} className="sr-only">{disabledReason}</span>
      </span>
    );
  },
);
Button.displayName = 'Button';
