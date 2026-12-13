import { cn } from '@/lib/utils';

/** TeamFlow brand mark (public/logo.png) with optional wordmark. */
export function Logo({ showWordmark = true, className, imgClassName, wordmarkClassName }: {
  showWordmark?: boolean;
  className?: string;
  imgClassName?: string;
  wordmarkClassName?: string;
}) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <img src="/logo.png" alt="TeamFlow logo" className={cn('h-8 w-8 rounded-lg object-cover shrink-0', imgClassName)} />
      {showWordmark && <span className={cn('font-bold text-lg leading-none', wordmarkClassName)}>TeamFlow</span>}
    </span>
  );
}
