import * as React from 'react';
import { cn } from '@/lib/utils';
// Native styled select (reliable, accessible) per spec.
const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(({ className, children, ...props }, ref) => (
  <select ref={ref} className={cn('flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50', className)} {...props}>{children}</select>
));
Select.displayName = 'Select';
export { Select };
