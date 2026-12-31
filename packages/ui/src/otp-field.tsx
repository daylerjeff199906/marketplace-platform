'use client';

import clsx from 'clsx';
import { useEffect, useId, useRef, useState } from 'react';
import { FieldShell, describedBy } from './forms';

const LENGTH = 6;
const digitsOnly = (v: string) => v.replace(/\D/g, '').slice(0, LENGTH);

/**
 * Código de 6 dígitos en casillas. Debajo hay un único input transparente: así funcionan el pegado, el autocompletado
 * del teléfono y los lectores de pantalla, y el formulario recibe el código entero en `name`.
 */
export function OtpField({
  label,
  name,
  error,
  hint,
  required,
}: {
  label: string;
  name: string;
  error?: string | undefined;
  hint?: string | undefined;
  required?: boolean | undefined;
}) {
  const id = useId();
  const [value, setValue] = useState('');
  const [focused, setFocused] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  // `form.reset()` también debe vaciar las casillas.
  useEffect(() => {
    const form = input.current?.form;
    const reset = () => setValue('');
    form?.addEventListener('reset', reset);
    return () => form?.removeEventListener('reset', reset);
  }, []);

  const active = focused ? Math.min(value.length, LENGTH - 1) : -1;

  return (
    <FieldShell id={id} label={label} error={error} hint={hint} required={required}>
      <div className="relative grid max-w-[336px] grid-cols-6 gap-2">
        {Array.from({ length: LENGTH }, (_, i) => (
          <span
            key={i}
            aria-hidden="true"
            data-testid="otp-cell"
            className={clsx(
              'flex aspect-square items-center justify-center rounded-input border-2 text-[20px] font-semibold tabular-nums text-obsidian',
              i === active ? 'border-forest bg-snow' : 'bg-cloud/50',
              i !== active && (error ? 'border-err-fg' : 'border-transparent'),
            )}
          >
            {value[i] ??
              (i === active ? <span className="h-5 w-0.5 animate-pulse bg-obsidian" /> : null)}
          </span>
        ))}
        <input
          ref={input}
          id={id}
          name={name}
          inputMode="numeric"
          autoComplete="one-time-code"
          required={required}
          value={value}
          onChange={(e) => setValue(digitsOnly(e.target.value))}
          onPaste={(e) => {
            // Pegar sustituye lo escrito, aunque ya estén las 6 casillas llenas.
            e.preventDefault();
            setValue(digitsOnly(e.clipboardData.getData('text')));
          }}
          // El cursor va siempre al final: las casillas se llenan y borran en orden.
          onSelect={(e) => e.currentTarget.setSelectionRange(value.length, value.length)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, error, hint)}
          className="absolute inset-0 size-full cursor-text text-base opacity-0"
        />
      </div>
    </FieldShell>
  );
}
