import React from 'react';

interface LogoProps {
  size?: number;
  className?: string;
  showText?: boolean;
  subtitle?: string;
}

/**
 * Approved Touchline Coach Logo:
 * Black-and-white "C" and football logo, where the football is formed
 * by the negative space inside the C.
 */
export const TouchlineLogo: React.FC<LogoProps> = ({
  size = 36,
  className = '',
  showText = false,
  subtitle,
}) => {
  return (
    <div className={`inline-flex items-center gap-2.5 ${className}`}>
      <div
        style={{ width: size, height: size }}
        className="relative shrink-0 rounded-xl overflow-hidden bg-black select-none border border-neutral-800 shadow-xs flex items-center justify-center"
      >
        <img
          src="/assets/aistudio/31961f3b-0362-49ff-81f0-6344f9c86947_37579935.jpg"
          alt="Touchline Coach Logo"
          width={size}
          height={size}
          className="w-full h-full object-cover select-none pointer-events-none"
          loading="eager"
        />
      </div>

      {showText && (
        <div className="flex flex-col leading-none">
          <span className="font-black tracking-wider text-base uppercase text-black dark:text-white">
            Touchline
          </span>
          <span className="font-semibold text-xs tracking-widest text-neutral-500 dark:text-neutral-400 uppercase">
            {subtitle || 'Coach'}
          </span>
        </div>
      )}
    </div>
  );
};
