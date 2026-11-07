import Link from 'next/link';
import { cn } from '@/lib/utils';

export function LogoMark({ className }: { className?: string }) {
  return (
    <span className={cn('grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-[10px] bg-white ring-1 ring-black/5', className)}>
      <img src="https://images.fillout.com/917623/v8v5aazidi/generated-images/g2vPm9vjZDtcj1BYFWGfzV/img_psajaq0PwQyfXOtL.jpg" alt="Quick Ads logo" className="h-full w-full scale-125 object-cover" />
    </span>
  );
}

export default function Logo({ to = '/', className }: { to?: string; className?: string }) {
  return (
    <Link href={to} className={cn('flex items-center gap-2.5', className)}>
      <LogoMark />
      <span className="text-[17px] font-semibold tracking-tight text-foreground">quickads</span>
    </Link>
  );
}
