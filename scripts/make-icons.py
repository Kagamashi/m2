#!/usr/bin/env python3
"""Rysuje ikony aplikacji (PNG) bez żadnych bibliotek zewnętrznych.

    python3 -I scripts/make-icons.py

Motyw ten sam, co ilustracja w nagłówku strony: niebo, słońce,
Bałtyk i dom ze świecącym oknem.
"""

import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "assets"

# ---------- paleta ----------
SKY_TOP = (253, 240, 217)
SKY_BOT = (248, 206, 151)
SUN = (239, 176, 85)
SEA_TOP = (74, 160, 174)
SEA_BOT = (15, 78, 95)
SAND_TOP = (238, 206, 162)
SAND_BOT = (221, 182, 133)
HOUSE = (20, 67, 79)
WINDOW = (255, 210, 125)


def lerp(a, b, t):
    t = max(0.0, min(1.0, t))
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def over(dst, src, alpha):
    """Nakłada kolor src na dst z zadanym kryciem."""
    if alpha <= 0:
        return dst
    if alpha >= 1:
        return src
    return tuple(round(dst[i] + (src[i] - dst[i]) * alpha) for i in range(3))


# geometria w układzie 0..1
HORIZON = 0.400      # niebo / morze
BEACH = 0.660        # morze / piasek
HOUSE_L, HOUSE_R = 0.255, 0.545
HOUSE_TOP, HOUSE_BOT = 0.505, 0.825
ROOF_APEX = (0.400, 0.285)
ROOF_L, ROOF_R = 0.215, 0.585
WIN_L, WIN_R = 0.330, 0.470
WIN_T, WIN_B = 0.570, 0.710
CHIM_L, CHIM_R = 0.487, 0.533
CHIM_T, CHIM_B = 0.320, 0.420
SUN_C = (0.760, 0.175)
SUN_R = 0.090


def in_roof(x, y):
    if y < ROOF_APEX[1] or y > HOUSE_TOP:
        return False
    t = (y - ROOF_APEX[1]) / (HOUSE_TOP - ROOF_APEX[1])
    left = ROOF_APEX[0] + (ROOF_L - ROOF_APEX[0]) * t
    right = ROOF_APEX[0] + (ROOF_R - ROOF_APEX[0]) * t
    return left <= x <= right


def sample(x, y, maskable):
    """Kolor punktu (x, y) w kwadracie 0..1."""
    if maskable:
        # Treść zmniejszona do bezpiecznego środka (80%), tło pełne.
        # Treść w bezpiecznym środku (80%), tło rozciągnięte do krawędzi.
        x = min(1.0, max(0.0, (x - 0.5) / 0.8 + 0.5))
        y = min(1.0, max(0.0, (y - 0.5) / 0.8 + 0.5))

    # niebo / morze / piasek
    if y < HORIZON:
        c = lerp(SKY_TOP, SKY_BOT, y / HORIZON)
        # słońce z miękką poświatą
        dx, dy = x - SUN_C[0], y - SUN_C[1]
        d = (dx * dx + dy * dy) ** 0.5
        if d < SUN_R - 0.004:
            c = SUN
        elif d < SUN_R + 0.004:
            c = over(c, SUN, (SUN_R + 0.004 - d) / 0.008)
        elif d < 0.20:
            c = over(c, SUN, ((0.20 - d) / (0.20 - SUN_R)) ** 2 * 0.42)
    elif y < BEACH:
        t = (y - HORIZON) / (BEACH - HORIZON)
        c = lerp(SEA_TOP, SEA_BOT, t)
        # odblask słońca na wodzie — miękki, rozszerzający się ku dołowi
        szer = 0.045 + t * 0.105
        dxs = abs(x - SUN_C[0])
        if dxs < szer:
            c = over(c, (255, 232, 184), 0.26 * (1 - dxs / szer) ** 1.4 * (1 - t * 0.35))
        # dwie delikatne fale
        for wy, w in ((0.490, 0.009), (0.578, 0.011)):
            if abs(y - wy) < w:
                c = over(c, (255, 255, 255), 0.20 * (1 - abs(y - wy) / w))
    else:
        c = lerp(SAND_TOP, SAND_BOT, (y - BEACH) / (1 - BEACH))

    # dom (komin, ściana, dach)
    if (CHIM_L <= x <= CHIM_R and CHIM_T <= y <= CHIM_B) \
            or (HOUSE_L <= x <= HOUSE_R and HOUSE_TOP <= y <= HOUSE_BOT) or in_roof(x, y):
        c = HOUSE
        if WIN_L <= x <= WIN_R and WIN_T <= y <= WIN_B:
            c = WINDOW
    return c


def render(size, maskable=False, ss=3):
    rows = []
    inv = 1.0 / (size * ss)
    for py in range(size):
        row = bytearray()
        for px in range(size):
            r = g = b = 0
            for sy in range(ss):
                y = (py * ss + sy + 0.5) * inv
                for sx in range(ss):
                    x = (px * ss + sx + 0.5) * inv
                    c = sample(x, y, maskable)
                    r += c[0]; g += c[1]; b += c[2]
            n = ss * ss
            row += bytes((r // n, g // n, b // n))
        rows.append(bytes(row))
    return rows


def write_png(path, rows, size):
    raw = b"".join(b"\x00" + r for r in rows)

    def chunk(tag, data):
        c = tag + data
        return struct.pack(">I", len(data)) + c + struct.pack(">I", zlib.crc32(c) & 0xFFFFFFFF)

    png = (b"\x89PNG\r\n\x1a\n"
           + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0))
           + chunk(b"IDAT", zlib.compress(raw, 9))
           + chunk(b"IEND", b""))
    path.write_bytes(png)
    print(f"zapisano {path.relative_to(ROOT)} ({size}×{size}, {len(png) // 1024} kB)")


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    for size, maskable, name in [
        (180, False, "icon-180.png"),   # apple-touch-icon
        (192, False, "icon-192.png"),
        (512, False, "icon-512.png"),
        (512, True, "icon-512-maskable.png"),
    ]:
        write_png(OUT / name, render(size, maskable, ss=3 if size <= 192 else 2), size)
