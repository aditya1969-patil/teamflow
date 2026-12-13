import * as React from 'react';
import * as AvatarPrimitive from '@radix-ui/react-avatar';
import { cn, initials } from '@/lib/utils';
const Avatar = React.forwardRef<React.ElementRef<typeof AvatarPrimitive.Root>, React.ComponentPropsWithoutRef<typeof AvatarPrimitive.Root>>(({ className, ...props }, ref) => <AvatarPrimitive.Root ref={ref} className={cn('relative flex h-9 w-9 shrink-0 overflow-hidden rounded-full', className)} {...props} />);
Avatar.displayName = 'Avatar';
const AvatarImage = React.forwardRef<React.ElementRef<typeof AvatarPrimitive.Image>, React.ComponentPropsWithoutRef<typeof AvatarPrimitive.Image>>(({ className, ...props }, ref) => <AvatarPrimitive.Image ref={ref} className={cn('aspect-square h-full w-full object-cover', className)} {...props} />);
AvatarImage.displayName = 'AvatarImage';
const AvatarFallback = React.forwardRef<React.ElementRef<typeof AvatarPrimitive.Fallback>, React.ComponentPropsWithoutRef<typeof AvatarPrimitive.Fallback>>(({ className, ...props }, ref) => <AvatarPrimitive.Fallback ref={ref} className={cn('flex h-full w-full items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary', className)} {...props} />);
AvatarFallback.displayName = 'AvatarFallback';
const apiOrigin = (import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api/v1').replace(/\/api\/v1\/?$/, '');
/** Locally stored avatars come back as API-relative paths (/uploads/avatars/...); resolve them against the API origin. */
export function resolveAvatarUrl(avatarUrl?: string | null): string | undefined {
  if (!avatarUrl) return undefined;
  return avatarUrl.startsWith('/') ? `${apiOrigin}${avatarUrl}` : avatarUrl;
}
export function UserAvatar({ name, avatarUrl, className }: { name: string; avatarUrl?: string | null; className?: string }) {
  const src = resolveAvatarUrl(avatarUrl);
  return <Avatar className={className}>{src ? <AvatarImage src={src} alt={name} /> : null}<AvatarFallback>{initials(name)}</AvatarFallback></Avatar>;
}
export { Avatar, AvatarImage, AvatarFallback };
