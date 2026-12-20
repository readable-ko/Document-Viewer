import { cn } from '@/lib/utils';
import type { DocFormat } from '@/formats/detect';
import { formatLabel } from '@/formats/labels';

export function FormatBadge({ format, className }: { format: DocFormat | null; className?: string }) {
  const label = formatLabel(format);
  return (
    <span
      className={cn(
        'grid size-14 shrink-0 place-items-center rounded-xl text-base font-bold text-white',
        label.className,
        className,
      )}
    >
      {label.name}
    </span>
  );
}
