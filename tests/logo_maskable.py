"""Verify maskable artwork with Pillow, outside the app dependency tree."""

from math import hypot
from pathlib import Path
import unittest

from PIL import Image


PUBLIC = Path(__file__).resolve().parents[1] / "public"


class MaskableLogoTest(unittest.TestCase):
    def test_full_artwork_edge_padding_and_safe_zone(self):
        with Image.open(PUBLIC / "icon-maskable-512-v2.png") as asset:
            image = asset.convert("RGB")
        with Image.open(PUBLIC / "icon-512.png") as asset:
            source = asset.convert("RGB")

        self.assertEqual(image.size, (512, 512))
        margin, size = 31, 450
        end = margin + size
        artwork = source.resize((size, size), Image.Resampling.LANCZOS)
        self.assertEqual(image.crop((margin, margin, end, end)).tobytes(), artwork.tobytes())

        furthest = 0.0
        ink_count = 0
        for y in range(512):
            for x in range(512):
                pixel = image.getpixel((x, y))
                if not (margin <= x < end and margin <= y < end):
                    edge_x = min(max(x, margin), end - 1)
                    edge_y = min(max(y, margin), end - 1)
                    self.assertEqual(pixel, image.getpixel((edge_x, edge_y)))
                r, g, b = pixel
                # Include neutral antialiasing while excluding ivory and the colored triangles.
                if r <= 235 and 0 <= r - g <= 5 and 0 <= g - b <= 8:
                    ink_count += 1
                    furthest = max(furthest, hypot(x - 255.5, y - 255.5))

        self.assertGreater(ink_count, 0)
        self.assertLessEqual(furthest, 512 * 0.4)
        print(f"Furthest ink pixel: {furthest:.2f} px (safe-zone radius: 204.80 px)")


if __name__ == "__main__":
    unittest.main()
