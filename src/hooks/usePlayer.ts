import { useCallback, useEffect, useRef, useState } from "react";
import { FPS } from "../video/audio";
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
  const pausedAt = useRef(0); // frame shown while no audio is moving

  const load = useCallback(
    (song: Song) => {
      if (currentId.current === song.id) return;
      URL.revokeObjectURL(url.current);
      url.current = URL.createObjectURL(song.blob);
      audio.src = url.current;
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
    pausedAt.current = from + Math.min(list[index].frames - 1, Math.floor(audio.currentTime * FPS));
    return pausedAt.current;
  }, [audio]);

  const seek = useCallback(
    (target: number) => {
      const list = songsRef.current;
      if (!list.length) return;
      const next = Math.max(0, Math.min(totalFrames(list) - 1, Math.round(target)));
      const { index, from } = songAt(list, next);
      const wasPlaying = !audio.paused;
      load(list[index]);
      audio.currentTime = (next - from) / FPS;
      pausedAt.current = next;
      if (wasPlaying) audio.play().catch(() => setPlaying(false));
    },
    [audio, load],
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
    const atEnd = pausedAt.current >= totalFrames(list) - 2;
    seek(atEnd ? 0 : pausedAt.current);
    audio
      .play()
      .then(() => setPlaying(true))
      .catch(() => setPlaying(false));
  }, [audio, pause, seek]);

  useEffect(() => {
    const ended = () => {
      const list = songsRef.current;
      const next = list.findIndex((song) => song.id === currentId.current) + 1;
      if (next > 0 && next < list.length) {
        seek(totalFrames(list.slice(0, next)));
        audio.play().catch(() => setPlaying(false));
      } else {
        pausedAt.current = Math.max(0, totalFrames(list) - 1);
        setPlaying(false);
      }
    };
    audio.addEventListener("ended", ended);
    return () => audio.removeEventListener("ended", ended);
  }, [audio, seek]);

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
