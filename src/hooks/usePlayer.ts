import { useCallback, useEffect, useRef, useState } from "react";
import { FPS, songGain } from "../video/audio";
import { songAt, totalFrames } from "../video/renderer";
import type { Song } from "../types";

/** Plays the songs one after another and knows which video frame that is. */
export const usePlayer = (songs: Song[]) => {
  const [audio] = useState(() => new Audio());
  const [playing, setPlaying] = useState(false);
  const songsRef = useRef(songs);
  songsRef.current = songs;
  const currentId = useRef<string | null>(null);
  const url = useRef("");
  const file = useRef<Blob | null>(null);
  const pausedAt = useRef(0); // frame shown while no audio is moving
  /**
   * The sound goes through a gain, so a song can play louder than recorded and fade. Made on the
   * first Play, as browsers allow sound only after a click.
   */
  const graph = useRef<{ ctx: AudioContext; gain: GainNode } | null>(null);
  const wire = useCallback(() => {
    if (graph.current) {
      void graph.current.ctx.resume();
      return;
    }
    try {
      const ctx = new AudioContext();
      const gain = ctx.createGain();
      ctx.createMediaElementSource(audio).connect(gain).connect(ctx.destination);
      graph.current = { ctx, gain };
    } catch {
      // Without Web Audio the volume can only go down, which the element does.
    }
  }, [audio]);
  /** Sets the loudness for `song`, `local` seconds into it. */
  const level = useCallback(
    (song: Song, local: number) => {
      const g = songGain(song, local);
      const node = graph.current;
      if (node) node.gain.gain.setTargetAtTime(g, node.ctx.currentTime, 0.02);
      else audio.volume = Math.min(1, g);
    },
    [audio],
  );

  const load = useCallback(
    (song: Song) => {
      if (currentId.current === song.id) return;
      // Pieces cut from one file keep playing the same file, only from another place.
      if (file.current !== song.blob) {
        URL.revokeObjectURL(url.current);
        url.current = URL.createObjectURL(song.blob);
        audio.src = url.current;
        file.current = song.blob;
      }
      currentId.current = song.id;
    },
    [audio],
  );

  const frame = useCallback(() => {
    if (audio.paused || audio.seeking) return pausedAt.current;
    const list = songsRef.current;
    const index = list.findIndex((song) => song.id === currentId.current);
    if (index < 0) return pausedAt.current;
    const from = totalFrames(list.slice(0, index));
    const song = list[index];
    const local = audio.currentTime - (song.start ?? 0);
    // A piece of a longer file ends before the file does: then the next song starts.
    if (song.start !== undefined && local >= song.frames / FPS) {
      next.current();
      return pausedAt.current;
    }
    level(song, local);
    pausedAt.current = from + Math.max(0, Math.min(song.frames - 1, Math.floor(local * FPS)));
    return pausedAt.current;
  }, [audio, level]);
  const next = useRef(() => {});

  const seek = useCallback(
    (target: number) => {
      const list = songsRef.current;
      if (!list.length) return;
      const next = Math.max(0, Math.min(totalFrames(list) - 1, Math.round(target)));
      const { index, from } = songAt(list, next);
      const wasPlaying = !audio.paused;
      const sameFile = file.current === list[index].blob;
      load(list[index]);
      const at = (list[index].start ?? 0) + (next - from) / FPS;
      // Going on into the next piece of the same file: no jump, so no gap in the sound.
      if (!sameFile || Math.abs(audio.currentTime - at) > 0.15) audio.currentTime = at;
      level(list[index], (next - from) / FPS);
      pausedAt.current = next;
      if (wasPlaying) audio.play().catch(() => setPlaying(false));
    },
    [audio, load, level],
  );

  const pause = useCallback(() => {
    frame();
    audio.pause();
    setPlaying(false);
  }, [audio, frame]);

  const toggle = useCallback(() => {
    if (!audio.paused) return pause();
    const list = songsRef.current;
    if (!list.length) return;
    wire();
    const atEnd = pausedAt.current >= totalFrames(list) - 2;
    seek(atEnd ? 0 : pausedAt.current);
    audio
      .play()
      .then(() => setPlaying(true))
      .catch(() => setPlaying(false));
  }, [audio, pause, seek, wire]);

  useEffect(() => {
    const ended = () => {
      const list = songsRef.current;
      const next = list.findIndex((song) => song.id === currentId.current) + 1;
      if (next > 0 && next < list.length) {
        seek(totalFrames(list.slice(0, next)));
        audio.play().catch(() => setPlaying(false));
      } else {
        audio.pause(); // a last piece stops here, though its file goes on
        pausedAt.current = Math.max(0, totalFrames(list) - 1);
        setPlaying(false);
      }
    };
    next.current = ended;
    // A piece ends while the file goes on: checked here too, when nothing asks for the frame.
    const tick = () => frame();
    audio.addEventListener("ended", ended);
    audio.addEventListener("timeupdate", tick);
    return () => {
      audio.removeEventListener("ended", ended);
      audio.removeEventListener("timeupdate", tick);
    };
  }, [audio, seek, frame]);

  // Keep playing the same song when the list around it changes.
  useEffect(() => {
    if (currentId.current && !songs.some((song) => song.id === currentId.current)) {
      audio.pause();
      currentId.current = null;
      setPlaying(false);
    }
    if (audio.paused) pausedAt.current = Math.min(pausedAt.current, Math.max(0, totalFrames(songs) - 1));
  }, [audio, songs]);

  return { playing, toggle, pause, seek, frame };
};
