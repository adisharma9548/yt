import React from 'react';
import {
  ArrowRight,
  ListVideo,
  Sliders,
  PauseCircle,
  Activity,
  LogIn,
  UserPlus,
  ShieldCheck,
} from 'lucide-react';

interface LandingPageProps {
  onGetStarted: () => void;
  onLogin: () => void;
}

const FEATURES = [
  {
    icon: ListVideo,
    title: 'PLAYLIST SUPPORT',
    description:
      'Paste a single YouTube video or a full public playlist URL, inspect every video, and pick exact items or ranges.',
  },
  {
    icon: Sliders,
    title: 'QUALITY SELECTION',
    description:
      'Choose Best Available, 4K, 1080p, 720p, 480p, or 360p with estimated file sizes and custom filename formatting.',
  },
  {
    icon: PauseCircle,
    title: 'QUEUE CONTROLS',
    description:
      'Pause, resume, skip the current video, cancel the entire queue, or retry failed downloads at any time.',
  },
  {
    icon: Activity,
    title: 'LIVE PROGRESS',
    description:
      'Track per-video percentages, download speed, ETA, and FFmpeg merge status in real time over WebSockets.',
  },
];

const STEPS = [
  {
    num: '01',
    title: 'PASTE URL',
    description: 'Enter a public YouTube video or playlist link, or import links from .txt, .csv, or .json.',
  },
  {
    num: '02',
    title: 'CHOOSE VIDEOS',
    description: 'Browse the extracted list and select individual videos or index ranges to include.',
  },
  {
    num: '03',
    title: 'CHOOSE QUALITY',
    description: 'Select your target resolution, filename pattern, and Save As or local destination folder.',
  },
  {
    num: '04',
    title: 'DOWNLOAD',
    description: 'Monitor live WebSocket progress and save your FFmpeg-merged MP4 files.',
  },
];

export const LandingPage: React.FC<LandingPageProps> = ({ onGetStarted, onLogin }) => {
  return (
    <div className="max-w-6xl mx-auto py-10 sm:py-14 px-4 font-mono">
      {/* Hero Section */}
      <section className="bg-theme-card border-4 border-black shadow-brutal-lg p-6 sm:p-10 mb-10 transition-colors duration-200">
        <div className="inline-flex items-center gap-2 bg-[#00FF66] text-black font-black text-xs px-3 py-1 border-2 border-black shadow-brutal-sm mb-5 uppercase">
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>LOCAL PYTHON + FFMPEG DOWNLOADER</span>
        </div>

        <h2 className="text-3xl sm:text-5xl lg:text-6xl font-black tracking-tight leading-none text-theme-text uppercase mb-5">
          RIPPER<span className="text-[#00FF66] bg-black px-2 border-3 border-black inline-block">.WINDOWS</span>
          <br />
          <span className="inline-block mt-2">YOUTUBE BATCH ENGINE</span>
        </h2>

        <p className="text-theme-secondary text-sm sm:text-base max-w-2xl mb-8 leading-relaxed">
          Analyze public YouTube videos and playlists, choose your exact quality and filenames, and download merged MP4 files locally with real-time queue controls and WebSocket progress tracking.
        </p>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-4">
          <button
            type="button"
            onClick={onGetStarted}
            className="neo-btn neo-btn-green text-sm sm:text-base px-6 py-3.5"
          >
            <UserPlus className="w-4 h-4" />
            <span>GET STARTED</span>
            <ArrowRight className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onLogin}
            className="neo-btn neo-btn-white text-sm sm:text-base px-6 py-3.5"
          >
            <LogIn className="w-4 h-4" />
            <span>LOGIN</span>
          </button>
        </div>

        <p className="mt-4 text-xs text-theme-muted font-bold">
          Requires a free local account (@gmail.com address only) to access the downloader wizard.
        </p>
      </section>

      {/* Features Section */}
      <section aria-labelledby="features-heading" className="mb-10">
        <div className="flex items-center gap-3 mb-5">
          <span className="bg-[#FFE600] text-black font-black text-xs px-2.5 py-1 border-2 border-black uppercase">
            CAPABILITIES
          </span>
          <h3 id="features-heading" className="text-xl sm:text-2xl font-black uppercase text-theme-text">
            BUILT FOR CONTROLLED BATCH DOWNLOADS
          </h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {FEATURES.map((feature) => {
            const Icon = feature.icon;
            return (
              <div
                key={feature.title}
                className="bg-theme-card border-3 border-black shadow-brutal p-5 flex flex-col gap-3 transition-colors duration-200"
              >
                <div className="w-10 h-10 bg-[#00FF66] text-black border-2 border-black flex items-center justify-center shadow-brutal-sm">
                  <Icon className="w-5 h-5" />
                </div>
                <h4 className="font-black text-sm text-theme-text uppercase tracking-wide">
                  {feature.title}
                </h4>
                <p className="text-xs text-theme-secondary leading-relaxed">
                  {feature.description}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* How It Works Section */}
      <section
        aria-labelledby="how-it-works-heading"
        className="bg-theme-card border-4 border-black shadow-brutal p-6 sm:p-8 transition-colors duration-200"
      >
        <div className="flex items-center gap-3 mb-6 pb-3 border-b border-theme-subtle">
          <span className="bg-black text-[#00FF66] font-black text-xs px-2.5 py-1 border-2 border-black uppercase">
            WORKFLOW
          </span>
          <h3 id="how-it-works-heading" className="text-xl sm:text-2xl font-black uppercase text-theme-text">
            HOW IT WORKS
          </h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {STEPS.map((step) => (
            <div
              key={step.num}
              className="bg-theme-surface border-2 border-black p-4 flex flex-col gap-2"
            >
              <span className="inline-block w-fit bg-[#00FF66] text-black font-black text-xs px-2 py-0.5 border border-black">
                STEP {step.num}
              </span>
              <h4 className="font-black text-sm text-theme-text uppercase">
                {step.title}
              </h4>
              <p className="text-xs text-theme-secondary leading-relaxed">
                {step.description}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
