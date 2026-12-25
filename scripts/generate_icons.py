#!/usr/bin/env python3
"""Generate crisp deep-space star-dome PNG icons (192x192 & 512x512) using Python stdlib only."""

import math
import os
import struct
import zlib

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS_DIR = os.path.join(BASE_DIR, "assets")
os.makedirs(ASSETS_DIR, exist_ok=True)


def write_png(path, width, height, rgb_bytes):
    def chunk(tag, data):
        return struct.pack("!I", len(data)) + tag + data + struct.pack("!I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    raw = bytearray()
    stride = width * 3
    for y in range(height):
        raw.append(0)
        raw.extend(rgb_bytes[y * stride : (y + 1) * stride])

    ihdr = struct.pack("!IIBBBBB", width, height, 8, 2, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)


def render_icon(size):
    buf = bytearray(size * size * 3)
    cx = cy = size / 2.0
    r_dome = size * 0.39

    # Stylized Big Dipper / Orion-inspired constellation star coordinates (normalized -1..1)
    stars = [
        (-0.32, -0.20, 0.048, (185, 225, 255)),
        (-0.12, -0.08, 0.036, (255, 250, 235)),
        (0.06, -0.02, 0.042, (255, 240, 200)),
        (0.26, 0.10, 0.056, (165, 215, 255)),
        (0.18, 0.30, 0.034, (255, 205, 155)),
        (-0.18, 0.24, 0.040, (220, 235, 255)),
        (0.0, -0.34, 0.030, (255, 130, 120)),
        (-0.26, 0.05, 0.020, (200, 220, 255)),
        (0.32, -0.18, 0.024, (220, 235, 255)),
        (-0.04, 0.16, 0.018, (210, 230, 255)),
    ]
    segments = [(0, 1), (1, 2), (2, 3), (3, 4), (4, 5), (5, 1)]

    def dist_to_segment(px, py, ax, ay, bx, by):
        dx, dy = bx - ax, by - ay
        l2 = dx * dx + dy * dy
        if l2 == 0:
            return math.hypot(px - ax, py - ay)
        t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / l2))
        return math.hypot(px - (ax + t * dx), py - (ay + t * dy))

    for y in range(size):
        ny = (y - cy) / r_dome
        for x in range(size):
            nx = (x - cx) / r_dome
            dist = math.hypot(nx, ny)

            # Deep space radial gradient
            bg_t = min(1.0, dist * 0.85)
            r = 7 + 16 * (1 - bg_t)
            g = 12 + 28 * (1 - bg_t)
            b = 28 + 52 * (1 - bg_t)

            # Diagonal Milky Way subtle glow inside dome
            if dist < 1.0:
                mw_d = abs(nx * 0.72 + ny * 0.69)
                mw = math.exp(-(mw_d * mw_d) / 0.18) * (1 - dist * dist * 0.45)
                r += 22 * mw
                g += 38 * mw
                b += 68 * mw

            # Crisp glowing sky-dome ring
            ring_d = abs(dist - 1.0)
            if ring_d < 0.055:
                ring = math.exp(-((ring_d / 0.018) ** 2))
                r += 65 * ring
                g += 165 * ring
                b += 245 * ring

            # Inner altitude ring
            ring2_d = abs(dist - 0.56)
            if ring2_d < 0.025:
                ring2 = math.exp(-((ring2_d / 0.009) ** 2)) * 0.35
                r += 65 * ring2
                g += 140 * ring2
                b += 220 * ring2

            # Constellation lines
            for i0, i1 in segments:
                d_seg = dist_to_segment(nx, ny, stars[i0][0], stars[i0][1], stars[i1][0], stars[i1][1])
                if d_seg < 0.024:
                    line_a = math.exp(-((d_seg / 0.010) ** 2)) * 0.55
                    r += 75 * line_a
                    g += 170 * line_a
                    b += 250 * line_a

            # Stars with soft halos
            for sx, sy, sr, col in stars:
                sd = math.hypot(nx - sx, ny - sy)
                if sd < sr * 4.5:
                    core = math.exp(-((sd / (sr * 0.65)) ** 2))
                    halo = math.exp(-((sd / (sr * 2.1)) ** 2)) * 0.45
                    w = min(1.0, core + halo)
                    r += col[0] * w
                    g += col[1] * w
                    b += col[2] * w

            idx = (y * size + x) * 3
            buf[idx] = max(0, min(255, int(r)))
            buf[idx + 1] = max(0, min(255, int(g)))
            buf[idx + 2] = max(0, min(255, int(b)))

    return bytes(buf)


def main():
    for sz in (192, 512):
        out = os.path.join(ASSETS_DIR, f"icon-{sz}.png")
        write_png(out, sz, sz, render_icon(sz))
        print(f"Generated {out} ({os.path.getsize(out) / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
