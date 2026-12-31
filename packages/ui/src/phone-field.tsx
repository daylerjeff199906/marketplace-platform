'use client';

import {
  PHONE_COUNTRIES,
  joinPhone,
  splitPhone,
  type PhoneCountryIso,
  type PhoneParts,
} from '@marketplace/contracts';
import clsx from 'clsx';
import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { Flag } from './flags';
import { FieldShell, describedBy } from './forms';

export interface PhoneFieldProps {
  label: string;
  name: string;
  /** Número guardado, con o sin código de país. */
  defaultValue?: string | undefined;
  error?: string | undefined;
  hint?: string | undefined;
  required?: boolean | undefined;
  disabled?: boolean | undefined;
  readOnly?: boolean | undefined;
  autoComplete?: string | undefined;
}

const OPTIONS = [...PHONE_COUNTRIES, { iso: null, name: 'Otro país', dial: '' }];

/** Teléfono / WhatsApp con bandera y código de país. El formulario recibe «+51999888777» en `name`. */
export function PhoneField({
  label,
  name,
  defaultValue = '',
  error,
  hint,
  required,
  disabled,
  readOnly,
  autoComplete = 'tel',
}: PhoneFieldProps) {
  const id = useId();
  const [parts, setParts] = useState<PhoneParts>(() => splitPhone(defaultValue));
  // Posición de la lista abierta (null: cerrada). Es `fixed` para que un diálogo con scroll no la recorte.
  const [place, setPlace] = useState<CSSProperties | null>(null);
  const open = place !== null;
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const country = OPTIONS.find((c) => c.iso === parts.iso)!;

  // `form.reset()` también debe limpiar el campo.
  useEffect(() => {
    const form = input.current?.form;
    const reset = () => setParts(splitPhone(defaultValue));
    form?.addEventListener('reset', reset);
    return () => form?.removeEventListener('reset', reset);
  }, [defaultValue]);

  useEffect(() => {
    if (open) list.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
    // La lista no sigue al campo: si la página se mueve, se cierra.
    const close = (e: Event) => {
      if (!list.current?.contains(e.target as Node)) setPlace(null);
    };
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  function show() {
    const r = box.current!.getBoundingClientRect();
    const below = window.innerHeight - r.bottom;
    const up = below < 280 && r.top > below;
    setPlace({
      left: r.left,
      maxHeight: Math.min(320, (up ? r.top : below) - 12),
      ...(up ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }),
    });
  }

  function change(raw: string) {
    if (raw.startsWith('+')) {
      // Pegado o autocompletado con código de país: se reparte entre el selector y el campo.
      const next = splitPhone(raw);
      setParts(next.iso ? next : { iso: parts.iso, number: `+${next.number}` });
      return;
    }
    let number = raw.replace(/[^\d ()-]/g, '');
    if (parts.iso === 'PE' && /^519\d{8}$/.test(number.replace(/\D/g, ''))) {
      number = number.replace(/\D/g, '').slice(2);
    }
    setParts({ iso: parts.iso, number });
  }

  function choose(iso: PhoneCountryIso | null) {
    setParts({ iso, number: parts.number.replace(/^\+/, '') });
    setPlace(null);
    input.current?.focus();
  }

  function onListKey(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      // Cierra solo la lista, no el diálogo que la contiene.
      e.preventDefault();
      e.stopPropagation();
      setPlace(null);
      toggle.current?.focus();
      return;
    }
    const items = [...list.current!.querySelectorAll<HTMLElement>('[role="option"]')];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step) {
      e.preventDefault();
      items[(at + step + items.length) % items.length]?.focus();
    }
  }

  return (
    <FieldShell id={id} label={label} error={error} hint={hint} required={required}>
      <div
        ref={box}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setPlace(null);
        }}
      >
        <div
          className={clsx(
            'flex items-center rounded-input border bg-snow has-[input:focus]:[outline:var(--focus-outline)] has-[input:focus]:outline-offset-2',
            (disabled || readOnly) && 'bg-paper',
            error ? 'border-err-fg' : 'border-mist',
          )}
        >
          <button
            ref={toggle}
            type="button"
            disabled={disabled || readOnly}
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-label={`País: ${country.name}${country.dial ? ` +${country.dial}` : ''}`}
            onClick={() => (open ? setPlace(null) : show())}
            className="flex shrink-0 items-center gap-1.5 self-stretch rounded-l-input border-r border-cloud pl-3 pr-2 hover:bg-paper disabled:pointer-events-none"
          >
            <Flag iso={parts.iso} />
            <ChevronDown aria-hidden="true" className="size-4 text-fog" />
          </button>
          {!parts.number.startsWith('+') ? (
            <span aria-hidden="true" className="pl-3 text-[15px] tabular-nums text-fog">
              +{country.dial}
            </span>
          ) : null}
          <input
            ref={input}
            id={id}
            type="tel"
            inputMode="tel"
            autoComplete={autoComplete}
            required={required}
            disabled={disabled}
            readOnly={readOnly}
            maxLength={22}
            value={parts.number}
            onChange={(e) => change(e.target.value)}
            placeholder={parts.iso === 'PE' ? '999 888 777' : parts.iso ? '' : '380 000 000'}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy(id, error, hint)}
            className="w-full min-w-0 rounded-r-input bg-transparent py-3 pl-2 pr-3.5 text-[15px] tabular-nums text-obsidian outline-none! placeholder:text-ash disabled:text-fog"
          />
          <input type="hidden" name={name} value={joinPhone(parts)} disabled={disabled} />
        </div>
        {open ? (
          <div
            ref={list}
            role="listbox"
            tabIndex={-1}
            aria-label="País"
            onKeyDown={onListKey}
            onMouseDown={(e) => e.preventDefault()}
            style={place}
            className="fixed z-50 w-64 overflow-y-auto rounded-input border border-mist bg-snow p-1"
          >
            {OPTIONS.map((c) => (
              <button
                key={c.name}
                type="button"
                role="option"
                aria-selected={c.iso === parts.iso}
                onClick={() => choose(c.iso)}
                className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-[14px] hover:bg-paper focus:bg-lime-wash"
              >
                <Flag iso={c.iso} />
                <span className="flex-1 truncate">{c.name}</span>
                {c.dial ? <span className="tabular-nums text-fog">+{c.dial}</span> : null}
                <Check
                  aria-hidden="true"
                  className={clsx('size-4 text-forest', c.iso !== parts.iso && 'invisible')}
                />
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </FieldShell>
  );
}
