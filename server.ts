import express from "express";
import path from "path";
import fs from "fs";
import os from "os";
import { exec } from "child_process";
import { promisify } from "util";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";

dotenv.config();

const execPromise = promisify(exec);

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: "500mb" }));
  app.use(express.urlencoded({ limit: "500mb", extended: true }));

  // FFmpeg Export API Endpoints
  app.post("/api/ffmpeg/session", async (_req, res) => {
    try {
      // Periodic cleanup of export sessions older than 30 minutes
      const exportsBaseDir = path.join(os.tmpdir(), "ffmpeg_exports");
      if (fs.existsSync(exportsBaseDir)) {
        const now = Date.now();
        const entries = await fs.promises.readdir(exportsBaseDir, { withFileTypes: true });
        for (const entry of entries) {
          if (entry.isDirectory()) {
            const dirPath = path.join(exportsBaseDir, entry.name);
            const stats = await fs.promises.stat(dirPath).catch(() => null);
            if (stats && now - stats.mtimeMs > 30 * 60 * 1000) {
              fs.rm(dirPath, { recursive: true, force: true }, () => {});
            }
          }
        }
      }

      const sessionId = `export_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
      const tmpDir = path.join(exportsBaseDir, sessionId);
      await fs.promises.mkdir(tmpDir, { recursive: true });
      return res.json({ sessionId });
    } catch (err: any) {
      console.error("FFmpeg session error:", err);
      return res.status(500).json({ error: "Failed to initialize FFmpeg export session" });
    }
  });

  app.post("/api/ffmpeg/upload-frames", async (req, res) => {
    try {
      const { sessionId, frames } = req.body;
      if (!sessionId || !Array.isArray(frames)) {
        return res.status(400).json({ error: "Invalid parameters" });
      }

      const tmpDir = path.join(os.tmpdir(), "ffmpeg_exports", sessionId);
      if (!fs.existsSync(tmpDir)) {
        return res.status(404).json({ error: "Session not found" });
      }

      for (const frame of frames) {
        const { index, dataUrl } = frame;
        if (!dataUrl) continue;
        const base64Data = dataUrl.replace(/^data:image\/[a-zA-Z]+;base64,/, "");
        const isJpeg = dataUrl.startsWith("data:image/jpeg");
        const ext = isJpeg ? "jpg" : "png";
        const fileName = `frame_${String(index).padStart(5, "0")}.${ext}`;
        const filePath = path.join(tmpDir, fileName);
        await fs.promises.writeFile(filePath, base64Data, "base64");
      }

      return res.json({ status: "ok", count: frames.length });
    } catch (err: any) {
      console.error("Frame upload error:", err);
      return res.status(500).json({ error: err?.message || "Failed to save frame batch" });
    }
  });

  app.post("/api/ffmpeg/compile", async (req, res) => {
    try {
      const { sessionId, fps = 60, format = "mp4", bitrate = 25000000 } = req.body;
      const tmpDir = path.join(os.tmpdir(), "ffmpeg_exports", sessionId);

      if (!fs.existsSync(tmpDir)) {
        return res.status(404).json({ error: "Session directory expired or missing" });
      }

      const files = await fs.promises.readdir(tmpDir);
      const hasJpg = files.some((f) => f.endsWith(".jpg"));
      const framePattern = hasJpg ? `${tmpDir}/frame_%05d.jpg` : `${tmpDir}/frame_%05d.png`;

      const ext = format === "mov" ? "mov" : format === "webm" ? "webm" : format === "gif" ? "gif" : "mp4";
      const outputPath = path.join(tmpDir, `output.${ext}`);

      let ffmpegCmd = "";
      if (format === "gif") {
        const palettePath = path.join(tmpDir, "palette.png");
        ffmpegCmd = `ffmpeg -y -framerate ${fps} -i "${framePattern}" -vf "scale=800:-1:flags=lanczos,palettegen" "${palettePath}" && ffmpeg -y -framerate ${fps} -i "${framePattern}" -i "${palettePath}" -filter_complex "scale=800:-1:flags=lanczos[x];[x][1:v]paletteuse" "${outputPath}"`;
      } else if (format === "webm") {
        ffmpegCmd = `ffmpeg -y -framerate ${fps} -i "${framePattern}" -c:v libvpx-vp9 -b:v ${bitrate} -maxrate ${bitrate} -bufsize ${bitrate * 2} -pix_fmt yuv420p "${outputPath}"`;
      } else if (format === "mov") {
        ffmpegCmd = `ffmpeg -y -framerate ${fps} -i "${framePattern}" -c:v libx264 -preset medium -b:v ${bitrate} -maxrate ${bitrate} -bufsize ${bitrate * 2} -pix_fmt yuv420p "${outputPath}"`;
      } else {
        // default MP4 H.264
        ffmpegCmd = `ffmpeg -y -framerate ${fps} -i "${framePattern}" -c:v libx264 -preset medium -b:v ${bitrate} -maxrate ${bitrate} -bufsize ${bitrate * 2} -pix_fmt yuv420p "${outputPath}"`;
      }

      console.log(`Executing FFmpeg: ${ffmpegCmd}`);
      await execPromise(ffmpegCmd);

      return res.json({
        success: true,
        downloadUrl: `/api/ffmpeg/download/${sessionId}?ext=${ext}`,
      });
    } catch (err: any) {
      console.error("FFmpeg compile error:", err);
      return res.status(500).json({ error: err.message || "Failed to compile video with FFmpeg" });
    }
  });

  app.get("/api/ffmpeg/download/:sessionId", async (req, res) => {
    try {
      const { sessionId } = req.params;
      const ext = (req.query.ext as string) || "mp4";
      const tmpDir = path.join(os.tmpdir(), "ffmpeg_exports", sessionId);
      const filePath = path.join(tmpDir, `output.${ext}`);

      if (!fs.existsSync(filePath)) {
        res.setHeader("Content-Type", "application/json");
        return res.status(404).json({ error: "File video hasil render tidak ditemukan atau sudah kedaluwarsa." });
      }

      const mimeTypes: Record<string, string> = {
        mp4: "video/mp4",
        mov: "video/quicktime",
        webm: "video/webm",
        gif: "image/gif",
      };

      const stat = await fs.promises.stat(filePath);
      const fileSize = stat.size;
      const range = req.headers.range;

      if (range) {
        const parts = range.replace(/bytes=/, "").split("-");
        const start = parseInt(parts[0], 10);
        const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
        const chunksize = end - start + 1;
        const file = fs.createReadStream(filePath, { start, end });
        const head = {
          "Content-Range": `bytes ${start}-${end}/${fileSize}`,
          "Accept-Ranges": "bytes",
          "Content-Length": chunksize,
          "Content-Type": mimeTypes[ext] || "video/mp4",
        };
        res.writeHead(206, head);
        file.pipe(res);
      } else {
        res.setHeader("Content-Type", mimeTypes[ext] || "video/mp4");
        res.setHeader("Content-Length", fileSize);
        res.setHeader("Content-Disposition", `attachment; filename="motion_stock_${sessionId}.${ext}"`);
        const fileStream = fs.createReadStream(filePath);
        fileStream.pipe(res);
      }
    } catch (err: any) {
      console.error("Download error:", err);
      return res.status(500).send("Error serving video file");
    }
  });

  // API endpoint for Canvas AI Code Generator
  app.post("/api/generate-canvas-code", async (req, res) => {
    try {
      const { prompt } = req.body;
      if (!prompt || typeof prompt !== "string") {
        return res.status(400).json({ error: "Prompt is required" });
      }

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.status(500).json({
          error: "GEMINI_API_KEY environment variable is not configured.",
        });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            "User-Agent": "aistudio-build",
          },
        },
      });

      const systemInstruction = `Anda adalah pengembang animasi HTML5 Canvas 2D profesional kelas dunia spesialis Stock Motion Graphics Seamless Loop.
Tugas Anda adalah membuat kode JavaScript murni dengan signature tepat:
function draw(ctx, time, width, height) {
  // kode di sini
}

ATURAN MULTI-PASS PERFECT SEAMLESS LOOPING (SANGAT WAJIB):
1. DILARANG KERAS menggunakan 'time' mentah secara langsung di dalam trigonometri Math.sin(time), Math.cos(time), atau ctx.rotate(time)!
   Sebab pada saat time berpindah dari 10.0 kembali ke 0.0 akan terjadi JEDA / LOMPATAN VISUAL (JUMP / POP).
2. TATA CARA MATEMATIKA LULUS SEAMLESS LOOP 100% SOFT:
   Gunakan struktur WAJIB ini di awal fungsi:
   const duration = 10;
   const normT = (time % duration) / duration; // Selalu bergerak mulus 0.0 -> 1.0
   const angle = normT * Math.PI * 2;          // Selalu bergerak mulus 0.0 -> 2*Math.PI (6.28318)

3. SEMUA ROTASI & TRIGO:
   - Gunakan Math.sin(angle * n), Math.cos(angle * n), ctx.rotate(angle * n) dengan 'n' HARUS ANGKA BULAT / INTEGER (seperti 1, 2, 3, 4, 5).
   - Karena sin(0*n) = sin(2*PI*n) = 0, posisi pada t=0s dan t=10s DIPASTIKAN PERSIS SAMA SEHINGGA LOOPING 100% SEAMLESS KONTINU TANPA JEDA!

4. PARTIKEL DENGAN PERGERAKAN LINIER (MISAL TERBANG/MENGAPUNG):
   - Jika partikel bergerak sepanjang sumbu X atau Y, gunakan modulo:
     const posX = (baseX + normT * width) % width;
   - ATAU buat alpha/opacity partikel memudar halus di ujung layar:
     const pAlpha = Math.sin(normT * Math.PI); // Fades in dari 0 pada t=0, puncaknya di pertengahan, dan fade out ke 0 pada t=duration!

5. CONTOH KODE MASTER SEAMLESS LOOPING:
function draw(ctx, time, width, height) {
  const duration = 10;
  const normT = (time % duration) / duration;
  const angle = normT * Math.PI * 2;

  // Background Sci-Fi
  ctx.fillStyle = '#0a0d1a';
  ctx.fillRect(0, 0, width, height);

  const cx = width / 2;
  const cy = height / 2;

  // Outer Ring Rotasi Seamless (1 putaran penuh per 10s)
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle * 1);
  ctx.strokeStyle = '#00f0ff';
  ctx.lineWidth = 4;
  ctx.shadowColor = '#00f0ff';
  ctx.shadowBlur = 20;
  ctx.strokeRect(-120, -120, 240, 240);
  ctx.restore();

  // Core Pulsa Seamless (3 gelombang per 10s)
  const pulse = Math.sin(angle * 3) * 25;
  ctx.fillStyle = '#ff007f';
  ctx.shadowColor = '#ff007f';
  ctx.shadowBlur = 30;
  ctx.beginPath();
  ctx.arc(cx, cy, 60 + pulse, 0, Math.PI * 2);
  ctx.fill();

  // Partikel Orbit Seamless
  for (let i = 0; i < 24; i++) {
    const pAngle = (i / 24) * Math.PI * 2 + angle * 2;
    const r = 200 + Math.sin(angle * 2 + i) * 20;
    const px = cx + Math.cos(pAngle) * r;
    const py = cy + Math.sin(pAngle) * r;
    ctx.fillStyle = '#00f0ff';
    ctx.beginPath();
    ctx.arc(px, py, 4, 0, Math.PI * 2);
    ctx.fill();
  }
}

6. Hasil keluaran HANYA berupa kode JavaScript murni tanpa penjelasan atau markdown triple backticks.
7. Bersihkan background di awal dengan warna gelap bergaya sci-fi/motion graphics.
8. Pastikan semua string properti CSS font selalu dibungkus kuotasi string lengkap.`;

      const response = await ai.models.generateContent({
        model: "gemini-3.6-flash",
        contents: prompt,
        config: {
          systemInstruction,
          temperature: 0.7,
        },
      });

      let rawText = response.text || "";

      // Extract raw javascript code from markdown code fences if present
      const codeBlockMatch = rawText.match(/```(?:javascript|js)?\s*([\s\S]*?)```/i);
      if (codeBlockMatch && codeBlockMatch[1]) {
        rawText = codeBlockMatch[1].trim();
      } else {
        rawText = rawText.replace(/```(?:javascript|js)?/gi, "").replace(/```/g, "").trim();
      }

      // Remove export & import statements if AI added them
      rawText = rawText.replace(/^\s*import\s+.*?;?\s*$/gm, "");
      rawText = rawText.replace(/^\s*export\s+(default\s+)?/gm, "").trim();

      return res.json({ code: rawText });
    } catch (err: any) {
      console.error("Gemini API error:", err);
      return res.status(500).json({
        error: err.message || "Gagal membuat kode canvas dari AI",
      });
    }
  });

  // Health check endpoint
  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  // Vite middleware for dev mode vs production static serving
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
