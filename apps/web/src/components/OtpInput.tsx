import { useRef, type ClipboardEvent, type KeyboardEvent } from 'react';
import { cn } from '@/lib/utils';

const LENGTH = 6;

/**
 * Six-box one-time-code input: auto-advance while typing, Backspace moves
 * back, paste fills all boxes. Calls onComplete once all 6 digits are in.
 */
export function OtpInput({ value, onChange, onComplete, disabled, invalid }: {
  value: string;
  onChange: (value: string) => void;
  onComplete?: (value: string) => void;
  disabled?: boolean;
  invalid?: boolean;
}) {
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const digits = Array.from({ length: LENGTH }, (_, i) => value[i] ?? '');

  const commit = (next: string) => {
    const clean = next.replace(/\D/g, '').slice(0, LENGTH);
    onChange(clean);
    if (clean.length === LENGTH) onComplete?.(clean);
    return clean;
  };

  const handleChange = (index: number, raw: string) => {
    const rawDigits = raw.replace(/\D/g, '');
    // Browser/SMS autofill can drop the whole code into one box.
    if (rawDigits.length > 1 && !(rawDigits.length === 2 && digits[index])) {
      const next = commit(rawDigits);
      refs.current[Math.min(next.length, LENGTH - 1)]?.focus();
      return;
    }
    const digit = rawDigits.slice(-1);
    const chars = digits.slice();
    chars[index] = digit;
    // Keep the value contiguous: dropping a digit clears everything after it
    // only when the box itself was cleared via typing over it.
    const next = commit(chars.join('').slice(0, digit ? LENGTH : index));
    if (digit && index < LENGTH - 1) refs.current[index + 1]?.focus();
    else if (digit && next.length === LENGTH) refs.current[index]?.blur();
  };

  const handleKeyDown = (index: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      e.preventDefault();
      const chars = digits.slice();
      chars[index - 1] = '';
      commit(chars.join('').slice(0, index - 1));
      refs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      e.preventDefault();
      refs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < LENGTH - 1) {
      e.preventDefault();
      refs.current[index + 1]?.focus();
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, LENGTH);
    if (!pasted) return;
    commit(pasted);
    refs.current[Math.min(pasted.length, LENGTH - 1)]?.focus();
  };

  return (
    <div className="flex justify-between gap-2" role="group" aria-label="One-time code">
      {digits.map((digit, i) => (
        <input
          key={i}
          ref={(el) => { refs.current[i] = el; }}
          value={digit}
          onChange={(e) => handleChange(i, e.target.value)}
          onKeyDown={(e) => handleKeyDown(i, e)}
          onPaste={handlePaste}
          onFocus={(e) => e.target.select()}
          disabled={disabled}
          inputMode="numeric"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          aria-label={`Digit ${i + 1} of 6`}
          aria-invalid={invalid || undefined}
          className={cn(
            'h-12 w-full min-w-0 rounded-md border border-input bg-background text-center text-lg font-semibold shadow-xs transition-colors',
            'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
            invalid && 'border-destructive focus-visible:ring-destructive/40',
          )}
        />
      ))}
    </div>
  );
}
