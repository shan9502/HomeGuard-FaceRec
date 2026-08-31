// components/ScanLine.tsx — Animated horizontal scan sweep overlay

import { motion } from 'framer-motion';

export function ScanLine() {
  return (
    <div className="scan-line-container" aria-hidden="true">
      <motion.div
        className="scan-line"
        animate={{ top: ['0%', '100%', '0%'] }}
        transition={{ duration: 4, repeat: Infinity, ease: 'linear' }}
      />
      {/* Secondary faster scan line */}
      <motion.div
        className="scan-line scan-line--secondary"
        animate={{ top: ['100%', '0%', '100%'] }}
        transition={{ duration: 6, repeat: Infinity, ease: 'linear', delay: 1 }}
      />
    </div>
  );
}
