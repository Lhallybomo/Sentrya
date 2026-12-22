interface SentryaLogoProps {
  size?: 'xs' | 'sm' | 'md' | 'lg';
  surface?: 'auto' | 'white' | 'plain';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<SentryaLogoProps['size']>, string> = {
  xs: 'h-5 sm:h-6',
  sm: 'h-7 sm:h-8',
  md: 'h-9 sm:h-11',
  lg: 'h-12 sm:h-16',
};

const PADDING_CLASSES: Record<NonNullable<SentryaLogoProps['size']>, string> = {
  xs: 'px-2 py-1 rounded-lg',
  sm: 'px-2.5 py-1 rounded-xl',
  md: 'px-3 py-1.5 rounded-xl',
  lg: 'px-4 py-2 rounded-2xl',
};

/**
 * Displays the exact approved SENTRYA logo without modifying its colors,
 * proportions, typography, or artwork.
 */
export function SentryaLogo({
  size = 'sm',
  surface = 'auto',
  className = '',
}: SentryaLogoProps) {
  const wrapperClass =
    surface === 'white'
      ? `inline-flex items-center justify-center bg-white shadow-sm shrink-0 ${PADDING_CLASSES[size]}`
      : surface === 'auto'
        ? `inline-flex items-center justify-center bg-transparent dark:bg-white dark:shadow-sm shrink-0 ${
            size === 'xs'
              ? 'dark:px-2 dark:py-1 dark:rounded-lg'
              : size === 'sm'
                ? 'dark:px-2.5 dark:py-1 dark:rounded-xl'
                : size === 'md'
                  ? 'dark:px-3 dark:py-1.5 dark:rounded-xl'
                  : 'dark:px-4 dark:py-2 dark:rounded-2xl'
          }`
        : 'inline-flex items-center justify-center shrink-0';

  return (
    <span className={`${wrapperClass} ${className}`}>
      <img
        src="/sentrya-logo.png"
        alt="SENTRYA"
        referrerPolicy="no-referrer"
        className={`${SIZE_CLASSES[size]} w-auto max-w-full object-contain block select-none`}
        draggable={false}
      />
    </span>
  );
}
