import type { Color } from '@/types';
import { cn } from '@/lib/cn';

type SwatchSource = Pick<Color, 'hex' | 'swatch_url' | 'name'> & {
  hex?: string | null;
};

interface ColorSwatchProps {
  color: SwatchSource;
  className?: string;
  title?: string;
}

/** Círculo de color sólido o muestra de estampado. */
export function ColorSwatch({ color, className, title }: ColorSwatchProps) {
  const label = title ?? color.name;
  const hasPattern = Boolean(color.swatch_url);

  if (hasPattern) {
    return (
      <span
        className={cn(
          'relative block shrink-0 overflow-hidden border border-black/10 shadow-inner bg-(--bg-main)',
          className,
        )}
        title={label}
        role="img"
        aria-label={label}
      >
        <img
          src={color.swatch_url!}
          alt=""
          className="absolute inset-0 size-full object-cover"
          draggable={false}
        />
      </span>
    );
  }

  const rawHex = color.hex?.trim();
  const hex =
    rawHex && /^#?[0-9a-fA-F]{3,8}$/.test(rawHex)
      ? rawHex.startsWith('#')
        ? rawHex
        : `#${rawHex}`
      : null;

  return (
    <span
      className={cn('block shrink-0 border border-black/10 shadow-inner', className)}
      style={{ backgroundColor: hex || '#C4B8A8' }}
      title={label}
      role="img"
      aria-label={label}
    />
  );
}
