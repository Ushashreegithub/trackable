import Image from 'next/image';

/** Calderys Traceable brand mark reusing the official Calderys logo. */
export function LogoMark({ size = 36, className }: { size?: number; className?: string }) {
  return (
    <span
      className={`inline-flex flex-none items-center justify-center rounded-lg bg-white px-2.5 py-1.5 shadow-sm ring-1 ring-slate-200/80 ${className ?? ''}`}
      style={{ height: size }}
    >
      <Image
        src="/calderys-logo.png"
        alt="Calderys Traceable logo"
        width={430}
        height={111}
        unoptimized
        priority
        className="h-full w-auto object-contain"
      />
    </span>
  );
}

export function Logo({ size = 36, tone = 'dark', subtitle }: { size?: number; tone?: 'dark' | 'light'; subtitle?: string }) {
  return (
    <span className="flex items-center gap-3">
      <LogoMark size={size} />
      <span className="leading-tight">
        <span className={`block text-lg font-bold tracking-tight ${tone === 'light' ? 'text-white' : 'text-slate-900'}`}>Calderys Traceable</span>
        {subtitle && <span className={`block text-xs ${tone === 'light' ? 'text-indigo-100/80' : 'text-slate-500'}`}>{subtitle}</span>}
      </span>
    </span>
  );
}
