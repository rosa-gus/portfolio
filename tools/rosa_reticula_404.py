"""Regenerate the 404 videos, first-frame poster, and media manifest."""

import argparse
import json
from pathlib import Path
from subprocess import PIPE, Popen, check_output
from tempfile import TemporaryDirectory

from PIL import Image, ImageChops, ImageOps

from rosa_reticula import __version__
from rosa_reticula_profiles import PROFILES, apply_profile_tones, profile_tables, treat_profile
from rosa_reticula_video import file_digest


SIZE = (1280, 720)
BLOCK = 2
FPS = "24000/1001"
PROFILE = "black"
BLACK_BLEND = 0.45
RETICLE_STRENGTH = 0.7
PREPARED_SIZE = tuple(dimension // BLOCK for dimension in SIZE)
PACKED_SIZE = (2 * SIZE[0], SIZE[1])
FFMPEG = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin"]
VP9 = ["-an", "-c:v", "libvpx-vp9", "-b:v", "0", "-crf", "16", "-deadline", "good",
       "-row-mt", "1", "-color_range", "tv", "-colorspace", "bt709",
       "-color_primaries", "bt709", "-color_trc", "bt709"]


def encode(source: Path, video: Path, flashlight: Path, poster: Path) -> int:
    width, height = SIZE
    filters = (f"fps={FPS},scale={width}:{height}:force_original_aspect_ratio=increase:flags=lanczos,"
               f"crop={width}:{height},setsar=1")
    decode = [*FFMPEG, "-threads", "4", "-i", str(source), "-map", "0:v:0", "-vf", filters,
              "-pix_fmt", "rgb24", "-threads", "1", "-f", "rawvideo", "pipe:1"]
    split = ("[0:v]scale=in_range=full:out_range=limited,format=yuv420p,split[packed][left];"
             f"[left]crop={width}:{height}:0:0[reticle]")
    compress = [*FFMPEG, "-f", "rawvideo", "-pixel_format", "gray", "-framerate", FPS,
                "-video_size", f"{PACKED_SIZE[0]}x{height}", "-i", "pipe:0",
                "-filter_complex", split,
                "-map", "[reticle]", *VP9, "-cpu-used", "3", "-threads", "6", str(video),
                "-map", "[packed]", *VP9, "-cpu-used", "5", "-tile-columns", "2", "-threads", "8",
                str(flashlight)]

    tones, _ = profile_tables(PROFILES[PROFILE])
    amplitude = [round(128 + RETICLE_STRENGTH * (value - 128)) for value in range(256)]
    black = Image.new("RGB", SIZE)
    packed = Image.new("L", PACKED_SIZE)
    frame_bytes = width * height * 3
    frames = 0
    with Popen(decode, stdout=PIPE) as decoder, Popen(compress, stdin=PIPE) as encoder:
        try:
            while raw := decoder.stdout.read(frame_bytes):
                if len(raw) != frame_bytes:
                    raise ValueError("Incomplete video frame")
                image = Image.frombytes("RGB", SIZE, raw)
                prepared = Image.blend(image, black, BLACK_BLEND)
                clean = apply_profile_tones(ImageOps.grayscale(prepared), tones)
                reduced = prepared.resize(PREPARED_SIZE, Image.Resampling.LANCZOS)
                reduced_clean = apply_profile_tones(ImageOps.grayscale(reduced), tones)
                screened = treat_profile(reduced, width=PREPARED_SIZE[0], profile=PROFILE)
                # Upscale only the signed difference to preserve the outlines.
                texture = ImageChops.subtract(screened, reduced_clean, offset=128)
                texture = texture.point(amplitude).resize(SIZE, Image.Resampling.NEAREST)
                reticle = ImageChops.add(clean, texture, offset=-128)
                if frames == 0:
                    reticle.save(poster, lossless=True)
                packed.paste(reticle, (0, 0))
                packed.paste(clean, (width, 0))
                encoder.stdin.write(packed.tobytes())
                frames += 1
        finally:
            decoder.stdout.close()
            encoder.stdin.close()

    if decoder.returncode or encoder.returncode or not frames:
        raise RuntimeError("Could not encode both 404 videos")
    return frames


def video_duration(path: Path, size: tuple[int, int], frames: int) -> float:
    probe = json.loads(check_output([
        "ffprobe", "-v", "error", "-count_frames", "-select_streams", "v:0",
        "-show_entries", "stream=width,height,nb_read_frames,r_frame_rate:format=duration",
        "-of", "json", str(path),
    ]))
    stream, = probe["streams"]
    if (stream["width"], stream["height"]) != size or int(stream["nb_read_frames"]) != frames:
        raise ValueError(f"Unexpected dimensions or frame count in {path.name}")
    if stream["r_frame_rate"] != FPS:
        raise ValueError(f"Unexpected frame rate in {path.name}")
    return float(probe["format"]["duration"])


def file_info(path: Path) -> dict:
    return {"file": path.name, "bytes": path.stat().st_size, "sha256": file_digest(path)}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Untreated video")
    parser.add_argument("output", type=Path, help="Directory for the 404 media")
    args = parser.parse_args()
    if not args.source.is_file():
        parser.error(f"Source file does not exist: {args.source}")
    args.output.mkdir(parents=True, exist_ok=True)

    with TemporaryDirectory(dir=args.output) as work:
        directory = Path(work)
        video = directory / "reticula.webm"
        flashlight = directory / "lanterna.webm"
        poster = directory / "reticula-poster.webp"
        manifest = directory / "reticula.json"
        frames = encode(args.source, video, flashlight, poster)
        duration = video_duration(video, SIZE, frames)
        if video_duration(flashlight, PACKED_SIZE, frames) != duration:
            raise ValueError("The 404 videos have different durations")
        metadata = {
            "source": args.source.name,
            "source_sha256": file_digest(args.source),
            "algorithm": "rosa-reticle",
            "algorithm_version": __version__,
            "treatment_profile": PROFILE,
            "color": "grayscale",
            "prepared_dimensions": PREPARED_SIZE,
            "pixel_block": [BLOCK, BLOCK],
            "upscaling": "nearest-neighbor",
            "upscaling_scope": "reticle_only",
            "reticle_strength": RETICLE_STRENGTH,
            "dimensions": SIZE,
            "fps": FPS,
            "frames": frames,
            "duration_seconds": duration,
            "video": {"codec": "vp9", **file_info(video)},
            "poster": {"frame": 0, **file_info(poster)},
            "preprocessing": {"blend_with_black": BLACK_BLEND, "playback_rate": 1},
            "flashlight_video": {"codec": "vp9", "dimensions": PACKED_SIZE,
                                 "layout": ["reticle", "clean"], **file_info(flashlight)},
        }
        manifest.write_text(json.dumps(metadata, indent=2) + "\n")
        for path in (video, flashlight, poster, manifest):
            path.replace(args.output / path.name)
    print(f"Exported {frames} frames ({duration:g} s) to {args.output}")


if __name__ == "__main__":
    main()
