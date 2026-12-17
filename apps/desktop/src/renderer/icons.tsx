import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement>;

function IconBase({ children, ...props }: IconProps): React.JSX.Element {
  return (
    <svg
      aria-hidden="true"
      fill="none"
      height="20"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.8"
      viewBox="0 0 24 24"
      width="20"
      {...props}
    >
      {children}
    </svg>
  );
}

export function DayIcon(props: IconProps): React.JSX.Element {
  return (
    <IconBase {...props}>
      <rect height="16" rx="3" width="16" x="4" y="5" />
      <path d="M8 3v4m8-4v4M4 9h16m-12 4h3m2 0h3m-8 4h3" />
    </IconBase>
  );
}

export function HistoryIcon(props: IconProps): React.JSX.Element {
  return (
    <IconBase {...props}>
      <path d="M4 12a8 8 0 1 0 2.3-5.7L4 8.6" />
      <path d="M4 4v4.6h4.6M12 8v4l2.8 1.8" />
    </IconBase>
  );
}

export function CalendarRangeIcon(props: IconProps): React.JSX.Element {
  return (
    <IconBase {...props}>
      <rect height="16" rx="3" width="16" x="4" y="5" />
      <path d="M8 3v4m8-4v4M4 9h16M8 13h3m2 4h3" />
    </IconBase>
  );
}

export function TrendsIcon(props: IconProps): React.JSX.Element {
  return <IconBase {...props}><path d="M4 18 9 12l4 3 7-9M16 6h4v4" /></IconBase>;
}

export function StatisticsIcon(props: IconProps): React.JSX.Element {
  return <IconBase {...props}><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M8 9h8M8 12h5M8 15h3" /></IconBase>;
}

export function InsightsIcon(props: IconProps): React.JSX.Element {
  return (
    <IconBase {...props}>
      <path d="M5 19V13M12 19V5M19 19V9" />
      <path d="M3 19h18" />
    </IconBase>
  );
}

export function ChevronLeftIcon(props: IconProps): React.JSX.Element {
  return <IconBase {...props}><path d="m15 18-6-6 6-6" /></IconBase>;
}

export function ChevronRightIcon(props: IconProps): React.JSX.Element {
  return <IconBase {...props}><path d="m9 18 6-6-6-6" /></IconBase>;
}

export function ChevronDownIcon(props: IconProps): React.JSX.Element {
  return <IconBase {...props}><path d="m7 10 5 5 5-5" /></IconBase>;
}

export function SettingsIcon(props: IconProps): React.JSX.Element {
  return (
    <IconBase {...props}>
      <path d="M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4Z" />
      <path d="m19 13.8 1.4 1.1-2 3.5-1.7-.7a8 8 0 0 1-2.4 1.4L14 21h-4l-.3-1.9a8 8 0 0 1-2.4-1.4l-1.7.7-2-3.5L5 13.8a8 8 0 0 1 0-2.8L3.6 9.9l2-3.5 1.7.7a8 8 0 0 1 2.4-1.4L10 4h4l.3 1.7a8 8 0 0 1 2.4 1.4l1.7-.7 2 3.5L19 11a8 8 0 0 1 0 2.8Z" />
    </IconBase>
  );
}

export function PulseIcon(props: IconProps): React.JSX.Element {
  return <IconBase {...props}><path d="M3 12h4l2-6 4 12 2-6h6" /></IconBase>;
}

export function RefreshIcon(props: IconProps): React.JSX.Element {
  return (
    <IconBase {...props}>
      <path d="M20 7v5h-5" />
      <path d="M19 12a7 7 0 1 0-2 5" />
    </IconBase>
  );
}

export function DownloadIcon(props: IconProps): React.JSX.Element {
  return <IconBase {...props}><path d="M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4" /></IconBase>;
}

export function CheckIcon(props: IconProps): React.JSX.Element {
  return <IconBase {...props}><path d="m5 12 4 4L19 6" /></IconBase>;
}

export function ShareIcon(props: IconProps): React.JSX.Element {
  return <IconBase {...props}><path d="M12 15V3m-4 4 4-4 4 4" /><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" /></IconBase>;
}
