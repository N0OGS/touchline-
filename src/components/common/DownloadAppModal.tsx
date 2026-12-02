import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import QRCode from 'qrcode';
import {
  X,
  Smartphone,
  Download,
  Copy,
  Check,
  ExternalLink,
  Package,
  Terminal,
  ShieldCheck,
  CheckCircle2,
  Sparkles,
  Share2,
  PlusSquare,
  Compass,
} from 'lucide-react';
import { PWAInstallState } from '../../hooks/usePWAInstall';
import { triggerHaptic } from '../../utils/haptics';
import { TouchlineLogo } from './TouchlineLogo';

interface DownloadAppModalProps {
  isOpen: boolean;
  onClose: () => void;
  pwaState: PWAInstallState;
}

export type PlatformTab = 'ios' | 'android' | 'apk';

export const DownloadAppModal: React.FC<DownloadAppModalProps> = ({
  isOpen,
  onClose,
  pwaState,
}) => {
  // Default to iOS tab if on Apple device, otherwise Android
  const [activeTab, setActiveTab] = useState<PlatformTab>(
    pwaState.isIOS ? 'ios' : 'android'
  );
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);
  const [copiedCli, setCopiedCli] = useState<boolean>(false);

  const appUrl =
    typeof window !== 'undefined' && window.location.origin.includes('localhost')
      ? 'https://ais-pre-ggcuhtkctpyvpczt5tqe4n-683338234183.asia-east1.run.app'
      : typeof window !== 'undefined'
      ? window.location.origin
      : 'https://ais-pre-ggcuhtkctpyvpczt5tqe4n-683338234183.asia-east1.run.app';

  useEffect(() => {
    if (isOpen) {
      if (pwaState.isIOS) {
        setActiveTab('ios');
      }
      QRCode.toDataURL(appUrl, {
        width: 320,
        margin: 1.5,
        color: {
          dark: '#000000',
          light: '#ffffff',
        },
      })
        .then((url) => setQrDataUrl(url))
        .catch((err) => console.error('Failed to generate QR code', err));
    }
  }, [isOpen, appUrl, pwaState.isIOS]);

  const handleCopyLink = async () => {
    triggerHaptic('medium');
    try {
      await navigator.clipboard.writeText(appUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // fallback
    }
  };

  const bubblewrapCommand = `npx @bubblewrap/cli init --manifest=${appUrl}/manifest.webmanifest\nnpx @bubblewrap/cli build`;

  const handleCopyCli = async () => {
    triggerHaptic('medium');
    try {
      await navigator.clipboard.writeText(bubblewrapCommand);
      setCopiedCli(true);
      setTimeout(() => setCopiedCli(false), 2200);
    } catch {
      // fallback
    }
  };

  const handleInstallClick = async () => {
    triggerHaptic('heavy');
    const success = await pwaState.promptInstall();
    if (success) {
      onClose();
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto">
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
          />

          {/* Modal Container */}
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 14 }}
            transition={{ type: 'spring', stiffness: 320, damping: 28 }}
            className="relative w-full max-w-lg bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-3xl shadow-2xl overflow-hidden z-10 text-black dark:text-white my-6"
          >
            {/* Modal Header */}
            <div className="p-5 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <TouchlineLogo size={40} />
                <div>
                  <h2 className="text-base font-black tracking-tight">Download Touchline Coach</h2>
                  <p className="text-xs text-neutral-500 font-medium">
                    Install to Apple iPhone, Android, or build an APK
                  </p>
                </div>
              </div>
              <motion.button
                whileTap={{ scale: 0.9 }}
                onClick={onClose}
                aria-label="Close download modal"
                className="p-2 rounded-xl text-neutral-500 hover:text-black dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-900 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </motion.button>
            </div>

            {/* Navigation Switcher Tabs (Apple iOS, Android, Standalone APK) */}
            <div className="px-5 pt-4 pb-2 border-b border-neutral-100 dark:border-neutral-900 flex gap-2">
              <button
                onClick={() => {
                  triggerHaptic('light');
                  setActiveTab('ios');
                }}
                className={`flex-1 py-2 px-2.5 rounded-xl text-[11px] font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  activeTab === 'ios'
                    ? 'bg-black text-white dark:bg-white dark:text-black shadow-sm'
                    : 'bg-neutral-100 dark:bg-neutral-900 text-neutral-500 hover:text-black dark:hover:text-white'
                }`}
              >
                <Share2 className="w-3.5 h-3.5" />
                Apple (iOS)
              </button>
              <button
                onClick={() => {
                  triggerHaptic('light');
                  setActiveTab('android');
                }}
                className={`flex-1 py-2 px-2.5 rounded-xl text-[11px] font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  activeTab === 'android'
                    ? 'bg-black text-white dark:bg-white dark:text-black shadow-sm'
                    : 'bg-neutral-100 dark:bg-neutral-900 text-neutral-500 hover:text-black dark:hover:text-white'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                Android
              </button>
              <button
                onClick={() => {
                  triggerHaptic('light');
                  setActiveTab('apk');
                }}
                className={`flex-1 py-2 px-2.5 rounded-xl text-[11px] font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  activeTab === 'apk'
                    ? 'bg-black text-white dark:bg-white dark:text-black shadow-sm'
                    : 'bg-neutral-100 dark:bg-neutral-900 text-neutral-500 hover:text-black dark:hover:text-white'
                }`}
              >
                <Package className="w-3.5 h-3.5" />
                Android APK
              </button>
            </div>

            {/* Tab Body */}
            <div className="p-5 max-h-[75vh] overflow-y-auto space-y-5">
              {/* QR Code Scanner (Shared across iOS and Android) */}
              {activeTab !== 'apk' && (
                <div className="flex flex-col items-center justify-center p-5 bg-neutral-50 dark:bg-neutral-900/60 border border-neutral-200 dark:border-neutral-800 rounded-2xl text-center">
                  <span className="text-[11px] font-black uppercase tracking-wider text-neutral-500 mb-2.5 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" /> Scan with Phone Camera
                  </span>

                  {qrDataUrl ? (
                    <div className="p-3 bg-white rounded-2xl shadow-md border border-neutral-200 inline-block">
                      <img
                        src={qrDataUrl}
                        alt="Touchline Coach Scan Code"
                        className="w-44 h-44 sm:w-52 sm:h-52 rounded-lg block"
                      />
                    </div>
                  ) : (
                    <div className="w-44 h-44 bg-neutral-200 dark:bg-neutral-800 animate-pulse rounded-2xl" />
                  )}

                  <p className="text-xs text-neutral-600 dark:text-neutral-400 mt-3 max-w-xs leading-relaxed">
                    Point your {activeTab === 'ios' ? 'iPhone / iPad' : 'Android'} camera at this code to launch Touchline Coach.
                  </p>
                </div>
              )}

              {/* Shared Link Copy Box */}
              {activeTab !== 'apk' && (
                <div className="p-3.5 bg-neutral-50 dark:bg-neutral-900/80 border border-neutral-200 dark:border-neutral-800 rounded-2xl space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-neutral-500">
                    <span>Direct App Link:</span>
                    <button
                      onClick={handleCopyLink}
                      className="flex items-center gap-1 text-[11px] font-bold text-black dark:text-white uppercase tracking-wider hover:underline cursor-pointer"
                    >
                      {copied ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-neutral-800 dark:text-neutral-200" /> Copied!
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" /> Copy Link
                        </>
                      )}
                    </button>
                  </div>
                  <div className="p-2 bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl font-mono text-[11px] text-neutral-700 dark:text-neutral-300 truncate select-all">
                    {appUrl}
                  </div>
                </div>
              )}

              {/* TAB 1: APPLE (iOS) */}
              {activeTab === 'ios' && (
                <div className="space-y-4">
                  <div className="p-4 bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl space-y-2 text-xs">
                    <span className="text-xs font-black uppercase tracking-wider text-black dark:text-white flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-neutral-500" />
                      Apple iOS Web App Support
                    </span>
                    <p className="text-neutral-600 dark:text-neutral-300 leading-relaxed">
                      Touchline Coach is built with official Apple Web Clip specifications (including <code className="text-[10px] font-mono">apple-touch-icon</code>, <code className="text-[10px] font-mono">apple-mobile-web-app-capable</code>, and dynamic safe-area cover).
                    </p>
                  </div>

                  <div className="space-y-3">
                    <h3 className="text-xs font-black uppercase tracking-wider text-black dark:text-white flex items-center gap-1.5">
                      <Compass className="w-4 h-4 text-neutral-500" /> How to Install on iPhone & iPad
                    </h3>
                    <ol className="space-y-3 text-xs text-neutral-600 dark:text-neutral-300">
                      <li className="flex items-start gap-2.5">
                        <span className="flex-shrink-0 w-5 h-5 rounded-full bg-black text-white dark:bg-white dark:text-black flex items-center justify-center font-bold text-[10px]">
                          1
                        </span>
                        <div>
                          Open <strong>Safari</strong> on your iPhone or iPad and navigate to the link above (or scan the QR code).
                        </div>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <span className="flex-shrink-0 w-5 h-5 rounded-full bg-black text-white dark:bg-white dark:text-black flex items-center justify-center font-bold text-[10px]">
                          2
                        </span>
                        <div>
                          Tap the <strong>Share button</strong> at the bottom of the screen (the square icon with an upward arrow <Share2 className="w-3.5 h-3.5 inline mx-0.5" />).
                        </div>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <span className="flex-shrink-0 w-5 h-5 rounded-full bg-black text-white dark:bg-white dark:text-black flex items-center justify-center font-bold text-[10px]">
                          3
                        </span>
                        <div>
                          Scroll down the share sheet and tap <strong className="text-black dark:text-white">“Add to Home Screen”</strong> (<PlusSquare className="w-3.5 h-3.5 inline mx-0.5" />).
                        </div>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <span className="flex-shrink-0 w-5 h-5 rounded-full bg-black text-white dark:bg-white dark:text-black flex items-center justify-center font-bold text-[10px]">
                          4
                        </span>
                        <div>
                          Tap <strong>“Add”</strong> in the top-right corner. Touchline Coach will immediately install to your iOS Home Screen!
                        </div>
                      </li>
                    </ol>
                  </div>

                  {/* iOS Native Perks */}
                  <div className="p-3.5 bg-neutral-50 dark:bg-neutral-900/60 border border-neutral-200 dark:border-neutral-800 rounded-2xl space-y-1.5 text-[11px] text-neutral-600 dark:text-neutral-400">
                    <div className="font-bold text-black dark:text-white flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-neutral-700 dark:text-neutral-300" />
                      What you get on Apple iOS:
                    </div>
                    <ul className="list-disc pl-4 space-y-1">
                      <li>Full-screen native experience without Safari URL bar or navigation buttons</li>
                      <li>High-contrast Touchline Coach app launcher icon on your Home Screen</li>
                      <li>Pitch-side offline data caching and automatic Supabase outbox synchronization</li>
                      <li>Smooth Apple-grade spring physics configured via Motion</li>
                    </ul>
                  </div>
                </div>
              )}

              {/* TAB 2: ANDROID */}
              {activeTab === 'android' && (
                <div className="space-y-4">
                  {/* 1-Tap Browser Install Button (if browser supports it) */}
                  {pwaState.canInstall && (
                    <motion.button
                      whileTap={{ scale: 0.97 }}
                      onClick={handleInstallClick}
                      className="w-full py-3.5 px-4 bg-black dark:bg-white text-white dark:text-black rounded-2xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg cursor-pointer"
                    >
                      <Download className="w-4 h-4" /> Install Touchline Coach to this Device
                    </motion.button>
                  )}

                  {/* Step-by-Step Android Installation Guide */}
                  <div className="space-y-3">
                    <h3 className="text-xs font-black uppercase tracking-wider text-black dark:text-white flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-neutral-500" /> How to Install on Android
                    </h3>
                    <ol className="space-y-2.5 text-xs text-neutral-600 dark:text-neutral-300">
                      <li className="flex items-start gap-2.5">
                        <span className="flex-shrink-0 w-5 h-5 rounded-full bg-black text-white dark:bg-white dark:text-black flex items-center justify-center font-bold text-[10px]">
                          1
                        </span>
                        <span>
                          Open <strong>Chrome</strong> on your Android phone and scan the QR code above or open the app link.
                        </span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <span className="flex-shrink-0 w-5 h-5 rounded-full bg-black text-white dark:bg-white dark:text-black flex items-center justify-center font-bold text-[10px]">
                          2
                        </span>
                        <span>
                          Tap the banner at the bottom that says <strong>“Add Touchline Coach to Home screen”</strong>, or tap Chrome’s menu (⋮) and tap <strong>“Install app”</strong>.
                        </span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <span className="flex-shrink-0 w-5 h-5 rounded-full bg-black text-white dark:bg-white dark:text-black flex items-center justify-center font-bold text-[10px]">
                          3
                        </span>
                        <span>
                          Android will automatically mint a system <strong>WebAPK</strong> onto your phone with tactile haptic vibration, offline caching, and native standalone windowing.
                        </span>
                      </li>
                    </ol>
                  </div>
                </div>
              )}

              {/* TAB 3: STANDALONE ANDROID APK */}
              {activeTab === 'apk' && (
                <div className="space-y-4">
                  {/* Android Package Specs */}
                  <div className="p-4 bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black uppercase tracking-wider text-black dark:text-white flex items-center gap-1.5">
                        <Package className="w-4 h-4 text-neutral-500" />
                        Android Package Specification
                      </span>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-black/10 dark:bg-white/10 font-bold">
                        Production Ready
                      </span>
                    </div>

                    <div className="space-y-1.5 text-xs">
                      <div className="flex justify-between">
                        <span className="text-neutral-500">Package Name:</span>
                        <span className="font-mono font-bold text-black dark:text-white">com.touchlinecoach.app</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-neutral-500">App Name:</span>
                        <span className="font-semibold text-black dark:text-white">Touchline Coach</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-neutral-500">Architecture:</span>
                        <span className="font-mono text-neutral-600 dark:text-neutral-400">Universal ARM64 / x86</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-neutral-500">Target Android OS:</span>
                        <span className="font-semibold text-black dark:text-white">Android 8.0 to Android 15</span>
                      </div>
                    </div>
                  </div>

                  {/* Method A: PWABuilder 1-Click APK Generator */}
                  <div className="p-4 bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl space-y-3">
                    <span className="text-xs font-black uppercase tracking-wider text-black dark:text-white block">
                      Method A: Instant APK Generator (PWABuilder)
                    </span>
                    <p className="text-xs text-neutral-600 dark:text-neutral-400">
                      Generate a signed Android APK package or Google Play AAB bundle from this app’s manifest in seconds:
                    </p>
                    <a
                      href={`https://www.pwabuilder.com/reportcard?site=${encodeURIComponent(appUrl)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => triggerHaptic('medium')}
                      className="w-full py-2.5 px-4 bg-black dark:bg-white text-white dark:text-black rounded-xl text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer transition-transform active:scale-95"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Generate Android APK via PWABuilder
                    </a>
                  </div>

                  {/* Method B: Bubblewrap CLI */}
                  <div className="p-4 bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black uppercase tracking-wider text-black dark:text-white flex items-center gap-1.5">
                        <Terminal className="w-4 h-4 text-neutral-500" />
                        Method B: Official Google Bubblewrap CLI
                      </span>
                      <button
                        onClick={handleCopyCli}
                        className="text-[11px] font-bold text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white uppercase tracking-wider flex items-center gap-1 cursor-pointer"
                      >
                        {copiedCli ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        {copiedCli ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <p className="text-xs text-neutral-600 dark:text-neutral-400">
                      To compile an unsigned or signed release <code>touchline-coach.apk</code> locally using the Android SDK:
                    </p>
                    <pre className="p-3 bg-black text-neutral-200 rounded-xl text-[11px] font-mono overflow-x-auto whitespace-pre leading-relaxed border border-neutral-800">
                      {bubblewrapCommand}
                    </pre>
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="p-4 bg-neutral-50 dark:bg-neutral-900/60 border-t border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
              <span className="text-[11px] font-mono text-neutral-500">
                Touchline Coach • Universal iOS & Android
              </span>
              <motion.button
                whileTap={{ scale: 0.95 }}
                onClick={onClose}
                className="py-1.5 px-4 bg-neutral-200 dark:bg-neutral-800 hover:bg-neutral-300 dark:hover:bg-neutral-700 text-black dark:text-white rounded-xl text-xs font-bold uppercase tracking-wider cursor-pointer transition-colors"
              >
                Close
              </motion.button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
