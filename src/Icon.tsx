import type { ReactNode, SVGProps } from 'react'
import { transportIconPaths } from './transportIcons'

type IconName = 'map' | 'route' | 'globe' | 'chart' | 'calendar' | 'upload' | 'shield' | 'check' | 'pin' | 'sun' | 'moon' | 'close' | 'left' | 'right' | 'down' | 'plus' | 'minus' | 'fit' | 'arrow' | 'merge' | 'plane' | 'car' | 'train' | 'boat' | 'question' | 'settings' | 'download' | 'search' | 'copy' | 'play' | 'pause' | 'trash' | 'undo'
const paths: Record<IconName, ReactNode> = {
  trash: <><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7" /></>,
  undo: <><path d="M3 9h10a7 7 0 0 1 0 14M3 9l5-5M3 9l5 5" transform="translate(0 -2)" /></>,
  pause: <><path d="M8 5v14M16 5v14" /></>,
  play: <path d="m8 4 12 8-12 8Z" />,
  copy: <><rect x="8" y="8" width="12" height="13" rx="2" /><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3" /></>,
  search: <><circle cx="10.5" cy="10.5" r="6" /><path d="m15 15 4.5 4.5" /></>,
  map: <><path d="m3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2Z" /><path d="M9 3v16M15 5v16" /></>,
  route: <><circle cx="6" cy="5" r="2" /><circle cx="18" cy="19" r="2" /><path d="M8 5h7a4 4 0 0 1 0 8H9a3 3 0 0 0 0 6h7" /></>,
  globe: <><circle cx="12" cy="12" r="9" /><ellipse cx="12" cy="12" rx="4" ry="9" /><path d="M3 12h18" /></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M7 3v4m10-4v4M3 10h18" /></>,
  chart: <><path d="M4 4v16h17M9 15v-4M14 15V7M19 15v-6" /></>,
  upload: <><path d="M12 15V3m-4 4 4-4 4 4M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5" /></>,
  check: <path d="m5 12 4 4L19 6" />,
  shield: <><path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6Z" /><path d="m8 12 3 3 5-6" /></>,
  pin: <><path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 0 1 14 0Z" /><circle cx="12" cy="10" r="2.5" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" /></>,
  moon: <path d="M20.5 13.1A8.5 8.5 0 0 1 10.9 3.5a8.5 8.5 0 1 0 9.6 9.6Z" />,
  close: <path d="m6 6 12 12M6 18 18 6" />,
  left: <path d="m14 6-6 6 6 6" />,
  right: <path d="m10 6 6 6-6 6" />,
  down: <path d="m6 9 6 6 6-6" />,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  fit: <><path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5" /><circle cx="12" cy="12" r="3" /></>,
  arrow: <path d="M5 12h14m-5-5 5 5-5 5" />,
  merge: <><path d="M5 20v-3c0-4 7-4 7-8V3m7 17v-3c0-4-7-4-7-8M8 7l4-4 4 4" /><circle cx="5" cy="21" r="1" /><circle cx="19" cy="21" r="1" /></>,
  plane: <path d="M12 3a2 2 0 0 1 2 2v4l7 4v2l-7-2v5l2 2v1l-4-1-4 1v-1l2-2v-5l-7 2v-2l7-4V5a2 2 0 0 1 2-2Z" />,
  car: <><path d="m5 9 2-5h10l2 5M4 16v3m16-3v3M3 9h18v7H3Z" /><path d="M6 12h2m8 0h2" /></>,
  train: <><rect x="5" y="3" width="14" height="15" rx="3" /><path d="M5 10h14M12 3v7M8 18l-3 3m11-3 3 3M8 14h1m6 0h1" /></>,
  boat: <>{transportIconPaths.ferry.map((path, index) => <path key={index} d={path} />)}</>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="m10 3-.6 2.3-1.7 1L5.4 5.7l-2 3.5 1.7 1.7v2.2l-1.7 1.7 2 3.5 2.3-.6 1.7 1 .6 2.3h4l.6-2.3 1.7-1 2.3.6 2-3.5-1.7-1.7v-2.2l1.7-1.7-2-3.5-2.3.6-1.7-1L14 3Z" /></>,
  download: <path d="M12 3v12m-4-4 4 4 4-4M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5" />,
  question: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9a2.5 2.5 0 1 1 4 2c-1 .6-1.5 1-1.5 2M12 16h.01" /></>,
}

/** Small, consistent interface icons; inherits the surrounding text colour. */
export default function Icon({ name, className = '', ...props }: SVGProps<SVGSVGElement> & { name: IconName }) {
  return <svg className={`ui-icon ${className}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...props}>{paths[name]}</svg>
}
