import { ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output } from "mediabunny";

/** An MP4 video, by its name or its kind. */
export const isVideo = (file: { name: string; type: string }) => /\.mp4$/i.test(file.name) || file.type === "video/mp4";

/** The name of the song made from a video: the same name, as .m4a. */
export const songName = (name: string) => name.replace(/\.mp4$/i, "") + ".m4a";

/**
 * The sound of an MP4 video as an M4A file, made in this browser: the picture is left out and the
 * sound is copied as it is, so nothing is lost and nothing is sent anywhere.
 */
export const soundOf = async (video: Blob): Promise<Blob> => {
  const input = new Input({ source: new BlobSource(video), formats: ALL_FORMATS });
  if (!(await input.getPrimaryAudioTrack())) throw new Error("This video has no sound");
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat(), target });
  const conversion = await Conversion.init({ input, output, video: { discard: true }, showWarnings: false });
  if (!conversion.isValid) throw new Error("The sound of this video cannot be kept");
  await conversion.execute();
  if (!target.buffer) throw new Error("The sound of this video cannot be kept");
  return new Blob([target.buffer], { type: "audio/mp4" });
};
