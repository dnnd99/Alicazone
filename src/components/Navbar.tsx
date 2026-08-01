import React from 'react';
import { 
  Video, 
  Camera, 
  Sparkles, 
  Monitor, 
  Code2
} from 'lucide-react';
import { AspectRatio, ResolutionOption } from '../types';

interface NavbarProps {
  aspectRatio: AspectRatio;
  setAspectRatio: (ar: AspectRatio) => void;
  resolution: ResolutionOption;
  setResolution: (res: ResolutionOption) => void;
  activePaletteId?: string;
  onSelectPalette?: (paletteId: string) => void;
  onOpenExportModal: () => void;
  onOpenQuickPasteHub: () => void;
  onTakeSnapshot: () => void;
  isRecording: boolean;
  fps: number;
}

export const Navbar: React.FC<NavbarProps> = ({
  aspectRatio,
  setAspectRatio,
  resolution,
  setResolution,
  onOpenExportModal,
  onOpenQuickPasteHub,
  onTakeSnapshot,
  isRecording,
  fps
}) => {
  return (
    <header id="app-navbar" className="h-16 bg-slate-900 border-b border-slate-800 text-slate-100 px-4 flex items-center justify-between z-30 select-none">
      {/* Brand Title */}
      <div className="flex items-center space-x-3">
        <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-cyan-500 via-indigo-500 to-fuchsia-500 p-0.5 shadow-lg shadow-cyan-500/20">
          <div className="w-full h-full bg-slate-950 rounded-[10px] flex items-center justify-center">
            <Sparkles className="w-5 h-5 text-cyan-400 animate-pulse" />
          </div>
        </div>
        <div>
          <div className="flex items-center space-x-2">
            <h1 className="font-semibold text-xs sm:text-sm tracking-widest bg-gradient-to-r from-slate-100 via-cyan-300 to-indigo-300 bg-[length:200%_auto] bg-clip-text text-transparent animate-pulse hover:tracking-widest transition-all duration-300">
              ALICAZONE MOTION LAB
            </h1>
          </div>
          <p className="text-[11px] text-slate-400 flex items-center space-x-2">
            <span>Canvas 2D Engine</span>
            <span>•</span>
            <span className="text-emerald-400 font-mono">{fps} FPS</span>
          </p>
        </div>
      </div>

      {/* Center Controls: Aspect Ratio & Resolution (Desktop & Mobile) */}
      <div className="flex items-center space-x-1.5 bg-slate-950/80 p-1 sm:p-1.5 rounded-lg border border-slate-800 overflow-x-auto max-w-[45vw] sm:max-w-none no-scrollbar">
        <div className="hidden sm:flex items-center space-x-1 px-1">
          <Monitor className="w-3.5 h-3.5 text-slate-400" />
          <span className="text-xs font-medium text-slate-400">Ratio:</span>
        </div>
        {(['16:9', '9:16', '1:1', '21:9'] as AspectRatio[]).map((ar) => (
          <button
            key={ar}
            id={`btn-aspect-${ar.replace(':', '-')}`}
            onClick={() => setAspectRatio(ar)}
            className={`px-2 py-1 text-[11px] sm:text-xs font-semibold rounded-md transition-all whitespace-nowrap min-h-[36px] sm:min-h-0 flex items-center justify-center ${
              aspectRatio === ar
                ? 'bg-cyan-500 text-slate-950 shadow-md shadow-cyan-500/20 font-bold'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
            }`}
          >
            {ar}
          </button>
        ))}

        <div className="hidden md:block h-4 w-[1px] bg-slate-800 my-auto mx-1" />

        <div className="hidden md:flex items-center space-x-1 px-1">
          <span className="text-xs font-medium text-slate-400">Res:</span>
        </div>
        {(['720p', '1080p', '2k', '4k'] as ResolutionOption[]).map((res) => (
          <button
            key={res}
            id={`btn-res-${res}`}
            onClick={() => setResolution(res)}
            className={`hidden md:block px-2.5 py-1 text-xs font-semibold rounded-md transition-all ${
              resolution === res
                ? 'bg-indigo-500 text-white shadow-md shadow-indigo-500/20'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
            }`}
          >
            {res.toUpperCase()}
          </button>
        ))}
      </div>

      {/* Export & Quick Paste Action Buttons */}
      <div className="flex items-center space-x-1.5 sm:space-x-2">
        <button
          id="btn-open-quick-paste-hub"
          onClick={onOpenQuickPasteHub}
          className="flex items-center space-x-1 sm:space-x-1.5 px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-bold text-white bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 border border-purple-500/40 rounded-lg transition-all shadow-md shadow-purple-600/20"
        >
          <Code2 className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
          <span className="hidden sm:inline">QUICK PASTE</span>
          <span className="sm:hidden">HUB</span>
        </button>

        <button
          id="btn-quick-snapshot"
          onClick={onTakeSnapshot}
          title="Take 4K PNG Snapshot"
          className="p-2 text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg transition-all min-h-[36px] min-w-[36px] flex items-center justify-center"
        >
          <Camera className="w-4 h-4" />
        </button>

        <button
          id="btn-record-video"
          onClick={onOpenExportModal}
          className={`flex items-center space-x-1 sm:space-x-2 px-2.5 sm:px-4 py-1.5 text-[11px] sm:text-xs font-bold rounded-lg transition-all shadow-lg min-h-[36px] ${
            isRecording
              ? 'bg-rose-600 text-white animate-pulse shadow-rose-600/30'
              : 'bg-gradient-to-r from-cyan-500 to-indigo-600 hover:from-cyan-400 hover:to-indigo-500 text-slate-950 font-extrabold shadow-cyan-500/20'
          }`}
        >
          <Video className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">{isRecording ? 'RECORDING...' : 'EXPORT VIDEO'}</span>
          <span className="sm:hidden">{isRecording ? 'REC' : 'EXPORT'}</span>
        </button>
      </div>
    </header>
  );
};
