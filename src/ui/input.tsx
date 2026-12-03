import { forwardRef, useState, type InputHTMLAttributes } from 'react';

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
}

/**
 * Shared text input.
 *
 * Restyled in Phase 12.39 to match the inventory-wizard sample look:
 *   - 11px uppercase tracking-wide slate-500 label
 *   - 36px tall, 7px radius, slate-200 border, white background
 *   - 13px text, 8/10 padding
 *   - teal focus ring (rgba(0,143,135,.15))
 *
 * Any className passed in (e.g. "w-40") is preserved for sizing/layout.
 */
export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, hint, id, className = '', onFocus, onBlur, ...rest }, ref) => {
    const inputId = id ?? label?.toLowerCase().replace(/\s+/g, '-');
    const [focused, setFocused] = useState(false);
    const borderColor = error ? 'var(--sb-danger)' : focused ? 'var(--sb-primary)' : 'var(--t-input-border)';
    return (
      <div className={`flex flex-col gap-1 ${className.includes('w-') ? '' : 'w-full'}`}>
        {label && (
          <label
            htmlFor={inputId}
            style={{
              fontSize: '12px',
              fontWeight: 600,
              color: 'var(--sb-text-secondary)',
              letterSpacing: 0,
              display: 'flex',
              gap: '3px',
              alignItems: 'center',
            }}
          >
            {label}
            {rest.required && <span style={{ color: 'var(--sb-danger)' }}>*</span>}
          </label>
        )}
        <input
          ref={ref}
          id={inputId}
          className={className}
          style={{
            width: '100%',
            padding: '8px 10px',
            fontSize: '13px',
            border: `1px solid ${borderColor}`,
            borderRadius: '7px',
            // A disabled field must look locked (same muted surface as Select),
            // or users take a read-only value for an editable one.
            background: rest.disabled ? 'var(--t-input-disabled-bg)' : 'var(--t-input-bg)',
            color: rest.disabled ? 'rgb(var(--c-ink-secondary))' : 'var(--sb-text)',
            cursor: rest.disabled ? 'not-allowed' : undefined,
            outline: 'none',
            transition: 'border-color .15s, box-shadow .15s',
            boxShadow: focused ? '0 0 0 3px rgba(0,143,135,.15)' : 'none',
          }}
          onFocus={(e) => { setFocused(true); onFocus?.(e); }}
          onBlur={(e)  => { setFocused(false); onBlur?.(e); }}
          {...rest}
        />
        {error && <p style={{ fontSize: '12px', color: 'var(--sb-danger)', margin: 0 }}>{error}</p>}
        {hint && !error && <p style={{ fontSize: '12px', color: 'rgb(var(--c-ink-tertiary))', margin: 0 }}>{hint}</p>}
      </div>
    );
  },
);
Input.displayName = 'Input';
