import React, { useState } from 'react';
import { MotionTemplate, MotionParams, AspectRatio, ResolutionOption } from '../types';
import { applyFilmGrain } from '../utils/canvasUtils';
import { 
  X, 
  Video, 
  Download, 
  Sparkles, 
  Loader2,
  CheckCircle2,
  Gauge,
  Activity,
  Film,
  Zap,
  Cpu
} from 'lucide-react';

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeTemplate: MotionTemplate;
  params: MotionParams;
  duration: number;
  aspectRatio: AspectRatio;
  resolution: ResolutionOption;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  targetFps?: number;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  isOpen,
  onClose,
  activeTemplate,
  params,
  duration,
  aspectRatio,
  resolution,
  canvasRef,
  targetFps = 60,
}) => {
  const [renderEngine, setRenderEngine] = useState<'ffmpeg' | 'browser'>('ffmpeg');
  const [bitrate, setBitrate] = useState<number>(25000000); // 25 Mbps
  const [exportFormat, setExportFormat] = useState<'mp4' | 'mov' | 'webm' | 'gif'>('mp4');
  const [exportFps, setExportFps] = useState<30 | 60>((targetFps === 30 ? 30 : 60) as 30 | 60);
  const [isRecording, setIsRecording] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [recordingProgress, setRecordingProgress] = useState(0);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [recordedVideoUrl, setRecordedVideoUrl] = useState<string | null>(null);
  const [recordedUrls, setRecordedUrls] = useState<{ mp4: string | null; mov: string | null; webm: string | null }>({
    mp4: null,
    mov: null,
    webm: null,
  });

  if (!isOpen) return null;

  // Helper to check supported MIME type for Browser MediaRecorder
  const getSupportedMimeType = (format: 'mp4' | 'mov' | 'webm' | 'gif') => {
    if (typeof MediaRecorder === 'undefined') return 'video/webm';
    if (format === 'mp4') {
      const mp4Types = ['video/mp4;codecs=avc1', 'video/mp4;codecs=h264', 'video/mp4'];
      for (const type of mp4Types) {
        if (MediaRecorder.isTypeSupported(type)) return type;
      }
    }
    if (format === 'mov') {
      const movTypes = ['video/quicktime', 'video/mp4;codecs=avc1', 'video/mp4'];
      for (const type of movTypes) {
        if (MediaRecorder.isTypeSupported(type)) return type;
      }
    }
    const webmTypes = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    for (const type of webmTypes) {
      if (MediaRecorder.isTypeSupported(type)) return type;
    }
    return 'video/webm';
  };

  // 1. FFmpeg Server Deterministic Frame-by-Frame Export
  const handleStartFfmpegExport = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    setIsRecording(true);
    setRecordingProgress(0);
    setStatusMessage('Memulai Sesi FFmpeg Studio...');
    setRecordedVideoUrl(null);

    try {
      // Create session
      const sessRes = await fetch('/api/ffmpeg/session', { method: 'POST' });
      const sessData = await sessRes.json();
      if (!sessRes.ok) throw new Error(sessData.error || 'Gagal membuat sesi export FFmpeg');
      const sessionId = sessData.sessionId;

      const totalFrames = Math.ceil(duration * exportFps);
      const batchSize = 6;
      let frameBatch: { index: number; dataUrl: string }[] = [];

      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas context tidak tersedia');

      for (let f = 0; f < totalFrames; f++) {
        const frameTime = f / exportFps;

        // Render frame presisi t = f / exportFps
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        activeTemplate.render(ctx, canvas.width, canvas.height, frameTime, duration, params);
        if (params.grainAmount && params.grainAmount > 0) {
          applyFilmGrain(ctx, canvas.width, canvas.height, params.grainAmount);
        }

        const dataUrl = canvas.toDataURL('image/jpeg', 0.98);
        frameBatch.push({ index: f, dataUrl });

        if (frameBatch.length >= batchSize || f === totalFrames - 1) {
          setStatusMessage(`Mengirim Frame (${f + 1}/${totalFrames})...`);
          const uploadRes = await fetch('/api/ffmpeg/upload-frames', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionId, frames: frameBatch }),
          });
          if (!uploadRes.ok) {
            const errData = await uploadRes.json().catch(() => ({}));
            throw new Error(errData.error || `Gagal mengunggah batch frame (${uploadRes.status})`);
          }
          frameBatch = [];
        }

        const progress = Math.min(92, Math.round(((f + 1) / totalFrames) * 88));
        setRecordingProgress(progress);
        
        // Yield thread for smooth UI update
        if (f % 3 === 0) {
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      }

      // Compile video via FFmpeg
      setStatusMessage(`Encoding Native FFmpeg [${exportFormat.toUpperCase()} @ ${exportFps} FPS]...`);
      const compileRes = await fetch('/api/ffmpeg/compile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          fps: exportFps,
          format: exportFormat,
          bitrate,
        }),
      });

      const compileData = await compileRes.json();
      if (!compileRes.ok) throw new Error(compileData.error || 'Pengkompilasian FFmpeg gagal');

      setRecordingProgress(100);
      setStatusMessage('Perekaman FFmpeg Selesai! Video Siap Diunduh.');
      setRecordedVideoUrl(compileData.downloadUrl);
    } catch (err: any) {
      console.error('FFmpeg export error:', err);
      alert('FFmpeg Export Error: ' + err.message);
    } finally {
      setIsRecording(false);
    }
  };

  // 2. Real-time Browser MediaRecorder Export
  const handleStartBrowserRecord = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    setIsRecording(true);
    setRecordingProgress(0);
    setStatusMessage('Merekam Canvas Stream Browser...');
    setRecordedVideoUrl(null);
    setRecordedUrls({ mp4: null, mov: null, webm: null });

    const mimeType = getSupportedMimeType(exportFormat);
    const stream = canvas.captureStream(exportFps);
    const mediaRecorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: bitrate,
    });

    const chunks: Blob[] = [];
    mediaRecorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };

    mediaRecorder.onstop = () => {
      const primaryBlob = new Blob(chunks, { type: mimeType });
      const primaryUrl = URL.createObjectURL(primaryBlob);
      setRecordedVideoUrl(primaryUrl);

      const mp4Blob = new Blob(chunks, { type: 'video/mp4' });
      const movBlob = new Blob(chunks, { type: 'video/quicktime' });
      const webmBlob = new Blob(chunks, { type: 'video/webm' });

      setRecordedUrls({
        mp4: URL.createObjectURL(mp4Blob),
        mov: URL.createObjectURL(movBlob),
        webm: URL.createObjectURL(webmBlob),
      });

      setIsRecording(false);
      setStatusMessage('Perekaman Browser Selesai!');
    };

    mediaRecorder.start();

    const interval = 100;
    let elapsed = 0;
    const timer = setInterval(() => {
      elapsed += interval / 1000;
      const progress = Math.min(100, Math.round((elapsed / duration) * 100));
      setRecordingProgress(progress);

      if (elapsed >= duration) {
        clearInterval(timer);
        mediaRecorder.stop();
      }
    }, interval);
  };

  const handleDownload = async () => {
    if (!recordedVideoUrl) return;

    if (recordedVideoUrl.startsWith('blob:')) {
      const a = document.createElement('a');
      a.href = recordedVideoUrl;
      a.download = `motion_stock_${exportFormat}_${exportFps}fps.${exportFormat}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      return;
    }

    try {
      setIsDownloading(true);
      const res = await fetch(recordedVideoUrl);
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `Download gagal (HTTP ${res.status})`);
      }

      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('text/html') || contentType.includes('application/json')) {
        const text = await res.text();
        throw new Error(`Server mengembalikan respon bukan video: ${text.substring(0, 100)}`);
      }

      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `motion_stock_${exportFormat}_${exportFps}fps.${exportFormat}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
    } catch (err: any) {
      console.error('Download error:', err);
      alert('Gagal mengunduh file video: ' + err.message);
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <div id="export-modal-backdrop" className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col">
        {/* Modal Header */}
        <div className="p-4 border-b border-slate-800 flex items-center justify-between bg-slate-900/80">
          <div className="flex items-center space-x-2">
            <Sparkles className="w-5 h-5 text-cyan-400" />
            <h2 className="text-base font-bold text-slate-100">Export Video Studio (FFmpeg Pro & Stream)</h2>
          </div>
          <button
            id="btn-close-modal"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white rounded-lg bg-slate-800 hover:bg-slate-700 transition-all"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Video Exporter Form */}
        <div className="p-5 space-y-4 max-h-[85vh] overflow-y-auto">
          {/* Engine Selector */}
          <div>
            <span className="text-slate-400 text-xs block mb-1.5 font-semibold flex items-center space-x-1">
              <Cpu className="w-3.5 h-3.5 text-cyan-400" />
              <span>Metode Rendering Export</span>
            </span>
            <div className="grid grid-cols-2 gap-3">
              <button
                id="btn-engine-ffmpeg"
                onClick={() => setRenderEngine('ffmpeg')}
                className={`p-3 rounded-xl border text-left transition-all ${
                  renderEngine === 'ffmpeg'
                    ? 'bg-gradient-to-br from-cyan-950 via-slate-900 to-indigo-950 border-cyan-400 text-cyan-300 shadow-md shadow-cyan-500/10'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                }`}
              >
                <div className="font-extrabold text-xs font-mono flex items-center space-x-1.5">
                  <Film className="w-4 h-4 text-cyan-400" />
                  <span>FFmpeg Pro Studio (Sangat Rekomendasi)</span>
                </div>
                <div className="text-[10px] text-slate-400 mt-1 leading-normal">
                  Render frame-by-frame presisi tinggi. 100% tanpa frame drop, FPS stabil kencang, dan looping seamless sempurna!
                </div>
              </button>

              <button
                id="btn-engine-browser"
                onClick={() => setRenderEngine('browser')}
                className={`p-3 rounded-xl border text-left transition-all ${
                  renderEngine === 'browser'
                    ? 'bg-gradient-to-br from-emerald-950 to-slate-900 border-emerald-400 text-emerald-300 shadow-md shadow-emerald-500/10'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                }`}
              >
                <div className="font-extrabold text-xs font-mono flex items-center space-x-1.5">
                  <Zap className="w-4 h-4 text-emerald-400" />
                  <span>Browser Stream (MediaRecorder)</span>
                </div>
                <div className="text-[10px] text-slate-400 mt-1 leading-normal">
                  Perekaman instan real-time langsung di browser. Cepat untuk preview cepat.
                </div>
              </button>
            </div>
          </div>

          <div className="p-3.5 bg-slate-950 rounded-xl border border-slate-800 space-y-1">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center space-x-1.5">
              <span>Rincian Rendering Video</span>
              {renderEngine === 'ffmpeg' && (
                <span className="px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 text-[10px] border border-cyan-500/30 font-mono">
                  FFMPEG DEDICATED
                </span>
              )}
            </h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              {renderEngine === 'ffmpeg'
                ? 'FFmpeg akan mengekstrak setiap frame secara independen sehingga tidak ada fluktuasi FPS atau lag sistem.'
                : 'Perekaman menggunakan MediaRecorder API browser.'}
            </p>
            <div className="pt-1 flex items-center space-x-3 text-xs font-mono text-cyan-400">
              <span>RES: {resolution.toUpperCase()} [{aspectRatio}]</span>
              <span>•</span>
              <span>DURASI: {duration} DETIK</span>
            </div>
          </div>

          {/* Target FPS Selector */}
          <div>
            <span className="text-slate-400 text-xs block mb-1.5 font-semibold flex items-center space-x-1">
              <Activity className="w-3.5 h-3.5 text-emerald-400" />
              <span>Target Frame Rate (FPS)</span>
            </span>
            <div className="grid grid-cols-2 gap-3">
              {[
                { fps: 30, label: '30 FPS', desc: 'Standard Broadcast & Microstock Web' },
                { fps: 60, label: '60 FPS', desc: 'Ultra Smooth Motion Graphics' },
              ].map((f) => (
                <button
                  key={f.fps}
                  id={`btn-fps-${f.fps}`}
                  onClick={() => setExportFps(f.fps as 30 | 60)}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    exportFps === f.fps
                      ? 'bg-gradient-to-br from-emerald-950 to-slate-900 border-emerald-400 text-emerald-300 shadow-md shadow-emerald-500/10'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                  }`}
                >
                  <div className="font-extrabold text-xs font-mono">{f.label}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5">{f.desc}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Target Format Selector */}
          <div>
            <span className="text-slate-400 text-xs block mb-1.5 font-semibold">Format Output Video</span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[
                { id: 'mp4', label: 'MP4 (.mp4)', desc: 'Standard H.264 / AVC' },
                { id: 'mov', label: 'MOV (.mov)', desc: 'Apple QuickTime' },
                { id: 'webm', label: 'WebM (.webm)', desc: 'Microstock VP9' },
                { id: 'gif', label: 'GIF (.gif)', desc: 'HD Animated GIF' },
              ].map((fmt) => (
                <button
                  key={fmt.id}
                  id={`btn-format-${fmt.id}`}
                  onClick={() => setExportFormat(fmt.id as any)}
                  className={`p-2.5 rounded-xl border text-left transition-all ${
                    exportFormat === fmt.id
                      ? 'bg-gradient-to-br from-indigo-950 to-purple-950 border-cyan-400 text-cyan-300 shadow-md shadow-cyan-500/10 font-bold'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                  }`}
                >
                  <div className="font-bold text-xs font-mono">{fmt.label}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5">{fmt.desc}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Bitrate Selector */}
          {exportFormat !== 'gif' && (
            <div>
              <span className="text-slate-400 text-xs block mb-1 font-semibold flex items-center space-x-1">
                <Gauge className="w-3.5 h-3.5 text-cyan-400" />
                <span>Encoding Bitrate</span>
              </span>
              <select
                id="select-bitrate"
                value={bitrate}
                onChange={(e) => setBitrate(Number(e.target.value))}
                className="w-full p-2.5 bg-slate-950 border border-slate-800 rounded-xl text-xs font-mono text-cyan-300 focus:outline-none focus:border-cyan-400"
              >
                <option value={15000000}>15 Mbps - Standard Web</option>
                <option value={25000000}>25 Mbps - High Quality Microstock</option>
                <option value={50000000}>50 Mbps - Master Pro Res</option>
                <option value={80000000}>80 Mbps - Ultra 4K Broadcast</option>
              </select>
            </div>
          )}

          {/* Progress Bar */}
          {isRecording && (
            <div className="space-y-2 p-4 bg-slate-950 rounded-xl border border-cyan-500/30">
              <div className="flex justify-between text-xs font-mono font-bold text-cyan-400">
                <span className="flex items-center space-x-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{statusMessage || 'PROSES RENDERING VIDEO...'}</span>
                </span>
                <span>{recordingProgress}%</span>
              </div>
              <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-cyan-500 via-indigo-500 to-emerald-500 transition-all"
                  style={{ width: `${recordingProgress}%` }}
                />
              </div>
            </div>
          )}

          {/* Recorded Video Result Download Options */}
          {recordedVideoUrl && (
            <div className="p-4 bg-emerald-950/30 border border-emerald-500/40 rounded-xl space-y-4">
              <div className="flex items-center space-x-2 text-emerald-400 font-bold text-xs">
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  Hasil Export Video Selesai! ({exportFps} FPS - {renderEngine.toUpperCase()})
                </span>
              </div>
              {exportFormat === 'gif' ? (
                <img src={recordedVideoUrl} alt="Exported GIF" className="w-full rounded-lg max-h-48 object-contain bg-black" />
              ) : (
                <video src={recordedVideoUrl} controls className="w-full rounded-lg max-h-48 bg-black" />
              )}

              <div className="space-y-2">
                <span className="text-[11px] font-bold text-slate-300 block">DOWNLOAD HASIL RENDER:</span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    id="btn-download-primary"
                    onClick={handleDownload}
                    disabled={isDownloading}
                    className="flex items-center justify-center space-x-2 py-3 px-4 bg-gradient-to-r from-emerald-400 to-teal-500 hover:from-emerald-300 hover:to-teal-400 disabled:opacity-50 text-slate-950 font-black rounded-xl text-xs transition-all shadow-lg shadow-emerald-500/20 active:scale-95 cursor-pointer"
                  >
                    {isDownloading ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Download className="w-4 h-4" />
                    )}
                    <span>{isDownloading ? 'MEMPROSES DOWNLOAD...' : `UNDUH HASIL RENDER (${exportFormat.toUpperCase()})`}</span>
                  </button>

                  <button
                    onClick={() => setRecordedVideoUrl(null)}
                    className="py-3 px-4 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold rounded-xl text-xs transition-all"
                  >
                    Render Ulang / Pilih Setting Lain
                  </button>
                </div>
              </div>
            </div>
          )}

          {!isRecording && !recordedVideoUrl && (
            <button
              id="btn-start-record-modal"
              onClick={renderEngine === 'ffmpeg' ? handleStartFfmpegExport : handleStartBrowserRecord}
              className={`w-full py-3.5 text-white font-extrabold text-xs rounded-xl shadow-lg transition-all flex items-center justify-center space-x-2 active:scale-98 ${
                renderEngine === 'ffmpeg'
                  ? 'bg-gradient-to-r from-cyan-500 via-indigo-600 to-purple-600 hover:from-cyan-400 hover:to-purple-500 shadow-cyan-500/20'
                  : 'bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 shadow-emerald-500/20'
              }`}
            >
              <Video className="w-4 h-4 text-cyan-200" />
              <span>
                MULAI RENDER VIDEO ({renderEngine === 'ffmpeg' ? 'FFMPEG STUDIO' : 'BROWSER STREAM'} - {duration}s @ {exportFps} FPS)
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

