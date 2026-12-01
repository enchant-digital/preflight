import { useEffect, useRef, useState } from 'react';

// Voice recorder with live waveform levels and a live transcript (Web Speech API where available).
export function useRecorder(maxSeconds = 120) {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [levels, setLevels] = useState<number[]>([]);
  const [transcript, setTranscript] = useState('');
  const [blob, setBlob] = useState<Blob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const stream = useRef<MediaStream | null>(null);
  const raf = useRef(0); const timer = useRef<any>(0); const speech = useRef<any>(null);
  const finalText = useRef('');

  const cleanup = () => {
    cancelAnimationFrame(raf.current); clearInterval(timer.current);
    stream.current?.getTracks().forEach(t => t.stop()); stream.current = null;
    try { speech.current?.stop(); } catch { /* noop */ }
  };
  useEffect(() => cleanup, []);

  async function start() {
    setError(null); setBlob(null); setTranscript(''); finalText.current = ''; setSeconds(0); setLevels([]);
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.current = s;
      const mr = new MediaRecorder(s); chunks.current = [];
      mr.ondataavailable = e => e.data.size && chunks.current.push(e.data);
      mr.onstop = () => { setBlob(new Blob(chunks.current, { type: mr.mimeType || 'audio/webm' })); cleanup(); };
      mr.start(); rec.current = mr; setRecording(true);
      // levels
      const ctx = new AudioContext(); const an = ctx.createAnalyser(); an.fftSize = 256;
      ctx.createMediaStreamSource(s).connect(an); const buf = new Uint8Array(an.frequencyBinCount);
      let lastPush = 0;
      const tick = (t: number) => {
        an.getByteTimeDomainData(buf);
        let peak = 0; for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
        if (t - lastPush > 90) { lastPush = t; setLevels(l => [...l.slice(-45), Math.min(1, peak / 64)]); }
        raf.current = requestAnimationFrame(tick);
      };
      raf.current = requestAnimationFrame(tick);
      const started = Date.now();
      timer.current = setInterval(() => { const sec = Math.floor((Date.now() - started) / 1000); setSeconds(sec); if (sec >= maxSeconds) stop(); }, 250);
      // live transcript
      const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (SR) {
        const sr = new SR(); sr.continuous = true; sr.interimResults = true; sr.lang = 'en-GB';
        sr.onresult = (e: any) => {
          let interim = '';
          for (let i = e.resultIndex; i < e.results.length; i++) {
            const r = e.results[i]; if (r.isFinal) finalText.current += r[0].transcript + ' '; else interim += r[0].transcript;
          }
          setTranscript((finalText.current + interim).trim());
        };
        sr.onerror = () => {}; try { sr.start(); speech.current = sr; } catch { /* noop */ }
      }
    } catch (e: any) { setError(e?.message?.includes('Permission') ? 'Microphone access was blocked.' : 'Could not start the microphone.'); cleanup(); }
  }
  function stop() { if (rec.current && rec.current.state !== 'inactive') rec.current.stop(); setRecording(false); }
  // Browsers without live speech recognition (Firefox, some Safari): transcribe on-device after recording.
  const [transcribing, setTranscribing] = useState(false);
  useEffect(() => {
    if (!blob || finalText.current.trim()) return;
    let cancelled = false; setTranscribing(true);
    transcribeBlob(blob).then(t => { if (!cancelled && t) setTranscript(t); }).catch(() => {}).finally(() => !cancelled && setTranscribing(false));
    return () => { cancelled = true; };
  }, [blob]);
  function reset() { cleanup(); setRecording(false); setBlob(null); setSeconds(0); setLevels([]); setTranscript(''); }
  return { recording, seconds, levels, transcript, blob, error, start, stop, reset, transcribing };
}

export const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// On-device Whisper (runs in the browser, nothing leaves the device). Loaded only when needed (~40 MB, cached after first use).
let asr: Promise<any> | null = null;
const TRANSFORMERS_CDN = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.0.2';
export async function transcribeBlob(blob: Blob): Promise<string> {
  const ctx = new AudioContext({ sampleRate: 16000 });
  const audio = await ctx.decodeAudioData(await blob.arrayBuffer());
  const data = audio.getChannelData(0); ctx.close();
  if (!asr) asr = import(/* @vite-ignore */ TRANSFORMERS_CDN).then((m: any) => m.pipeline('automatic-speech-recognition', 'Xenova/whisper-tiny.en'));
  const pipe = await asr;
  const out = await pipe(data, { chunk_length_s: 30, stride_length_s: 5 });
  return (Array.isArray(out) ? out.map((o: any) => o.text).join(' ') : out.text || '').trim();
}
