export const LOGO_SRC =
  '/assets/aistudio/Screenshot_20261204_121707_Permission_controller_388bbee5.jpg';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
}

export function BrandLogo({ size = 'md' }: BrandLogoProps) {
  const dim =
    size === 'sm' ? 'w-9 h-9 rounded-lg' : size === 'lg' ? 'w-14 h-14 rounded-2xl' : 'w-10 h-10 rounded-xl';

  return (
    <div
      className={`${dim} shrink-0 overflow-hidden bg-white border border-slate-200 dark:border-slate-700/80 shadow-sm flex items-center justify-center`}
    >
      <img
        src={LOGO_SRC}
        alt="PragatiX Buzzer logo"
        referrerPolicy="no-referrer"
        className="w-full h-full object-cover object-center scale-[2.15]"
      />
    </div>
  );
}
